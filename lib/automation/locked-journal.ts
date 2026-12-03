import { randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import { dirname, parse, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { z } from "zod";

/** Cooperative local OS lock and fsynced atomic journal. Never reclaims locks or resets data. */
export function createLockedJournal<T>(options: { filePath: string; lockWaitMs?: number }, validate: (raw: unknown) => T) {
  const filePath = resolve(options.filePath);
  const lockPath = `${filePath}.lock`;
  const lockWaitMs = z.number().int().min(0).max(30_000).parse(options.lockWaitMs ?? 2000);
  async function safeParents() {
    let path = dirname(filePath);
    while (true) {
      const stat = await fs.lstat(path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_DRAFT_PATH");
      if (path === parse(path).root) break;
      path = dirname(path);
    }
  }
  async function safeTarget(path: string, missing = false) {
    try {
      const stat = await fs.lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) throw new Error("UNSAFE_DRAFT_PATH");
      return stat;
    } catch (error) {
      if (missing && (error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async function withLock<T>(fn: () => Promise<T>): Promise<T> {
    await safeParents();
    const started = performance.now();
    let handle;
    while (!handle) {
      try { handle = await fs.open(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        await safeTarget(lockPath, true);
        if (performance.now() - started >= lockWaitMs) throw new Error("DRAFT_LOCK_UNAVAILABLE");
        await new Promise(r => setTimeout(r, Math.min(20, lockWaitMs - (performance.now() - started))));
      }
    }
    const owned = await handle.stat();
    try { return await fn(); }
    finally {
      try {
        await safeParents();
        const current = await safeTarget(lockPath, true);
        if (current?.dev !== owned.dev || current.ino !== owned.ino) throw new Error("DRAFT_LOCK_OWNERSHIP_LOST");
        await fs.unlink(lockPath);
      } finally { await handle.close(); }
    }
  }
  async function load(): Promise<T> {
    await safeParents();
    await safeTarget(filePath);
    const handle = await fs.open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1) throw new Error("UNSAFE_DRAFT_PATH");
      return validate(JSON.parse(await fs.readFile(handle, "utf8")));
    } finally { await handle.close(); }
  }
  async function persist(store: T, recheck: () => Promise<void>, initialize = false): Promise<void> {
    validate(store);
    const temporary = `${filePath}.${randomUUID()}.tmp`;
    const handle = await fs.open(temporary, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    try {
      await handle.writeFile(JSON.stringify(store), "utf8");
      await handle.sync();
      await recheck(); // Current server authority, after waiting and immediately before publication.
      await safeParents();
      await safeTarget(filePath, initialize);
      if (initialize) await fs.link(temporary, filePath); // Atomic no-clobber publication (EEXIST fails closed).
      else await fs.rename(temporary, filePath);
      const directory = await fs.open(dirname(filePath), constants.O_RDONLY);
      try { await directory.sync(); } finally { await directory.close(); }
    } finally {
      await handle.close();
      await fs.unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }
  return { withLock, load, persist, safeTarget };
}
