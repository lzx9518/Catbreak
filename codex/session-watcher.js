"use strict";
/**
 * Follows every Codex session file and reports the entries appended to it.
 *
 * Polls file sizes instead of using fs events: Codex may keep a session file open while
 * writing, and macOS then sends no event for the directory. Polling also needs no
 * dependencies, so the script runs as is from inside the packaged app.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCAN_MS = exports.ACTIVE_POLL_MS = void 0;
exports.parseJsonlChunk = parseJsonlChunk;
exports.isSubagentMeta = isSubagentMeta;
exports.watchSessions = watchSessions;
const promises_1 = require("fs/promises");
const session_finder_1 = require("./session-finder");
const debug = !!process.env.COMPANION_DEBUG;
const MAX_CHUNK_BYTES = 5 * 1024 * 1024; // 5 MB
const META_BYTES = 4096;
/** How often files with recent writes are checked. */
exports.ACTIVE_POLL_MS = 1_000;
/** How often all files are checked, to notice new and resumed threads. */
exports.SCAN_MS = 5_000;
const ACTIVE_FOR_MS = 60 * 60_000;
/** Parse complete lines; returns the unfinished tail for the next read. */
function parseJsonlChunk(chunk, previousRemainder = Buffer.alloc(0)) {
    const combined = Buffer.concat([previousRemainder, chunk]);
    const end = combined.lastIndexOf(0x0a) + 1;
    const entries = [];
    for (const line of combined.toString('utf8', 0, end).split('\n')) {
        if (!line.trim())
            continue;
        try {
            entries.push(JSON.parse(line));
        }
        catch {
            // Skip a malformed line
        }
    }
    return { entries, remainder: combined.subarray(end) };
}
async function readBytes(path, offset, length) {
    const fd = await (0, promises_1.open)(path, 'r');
    try {
        const buf = Buffer.alloc(length);
        const { bytesRead } = await fd.read(buf, 0, length, offset);
        return buf.subarray(0, bytesRead);
    }
    finally {
        await fd.close();
    }
}
/** Helper threads started by Codex itself: their endings are not the user's to act on. */
function isSubagentMeta(head) {
    return /"source"\s*:\s*\{\s*"subagent"/.test(head) || /"thread_source"\s*:\s*"subagent"/.test(head);
}
/**
 * Follow all sessions. What is already in the files at startup is skipped; a file that
 * appears later is read from its beginning.
 */
async function watchSessions(onEvent, options = {}) {
    const { root = session_finder_1.SESSIONS_DIR, activePollMs = exports.ACTIVE_POLL_MS, scanMs = exports.SCAN_MS } = options;
    const files = new Map();
    let closed = false;
    let timer = null;
    let lastScan = Date.now();
    async function readNew(path, state) {
        try {
            let { size } = await (0, promises_1.stat)(path);
            if (size < state.offset) {
                // Rewritten shorter: old offsets mean nothing, so carry on from the new end.
                state.offset = size;
                state.remainder = Buffer.alloc(0);
                return;
            }
            while (size > state.offset && !closed) {
                state.lastGrowth = Date.now();
                state.subagent ??= isSubagentMeta((await readBytes(path, 0, META_BYTES)).toString('utf8'));
                const chunk = await readBytes(path, state.offset, Math.min(size - state.offset, MAX_CHUNK_BYTES));
                if (chunk.length === 0)
                    return;
                state.offset += chunk.length;
                const parsed = parseJsonlChunk(chunk, state.remainder);
                state.remainder = parsed.remainder;
                if (!state.subagent)
                    for (const entry of parsed.entries)
                        onEvent(entry, path);
                size = (await (0, promises_1.stat)(path)).size;
            }
        }
        catch {
            // Removed or unreadable right now; the next round tries again
        }
    }
    async function round() {
        const now = Date.now();
        if (now - lastScan >= scanMs) {
            lastScan = now;
            for (const path of await (0, session_finder_1.listSessionFiles)(root)) {
                let state = files.get(path);
                if (!state) {
                    if (debug)
                        console.error(`[session-watcher] new session file ${path}`);
                    state = { offset: 0, remainder: Buffer.alloc(0), lastGrowth: now };
                    files.set(path, state);
                }
                await readNew(path, state);
            }
            return;
        }
        for (const [path, state] of files) {
            if (now - state.lastGrowth < ACTIVE_FOR_MS)
                await readNew(path, state);
        }
    }
    function schedule() {
        if (closed)
            return;
        timer = setTimeout(() => {
            round().catch(() => { }).finally(schedule);
        }, activePollMs);
    }
    for (const path of await (0, session_finder_1.listSessionFiles)(root)) {
        try {
            const info = await (0, promises_1.stat)(path);
            files.set(path, { offset: info.size, remainder: Buffer.alloc(0), lastGrowth: info.mtimeMs });
        }
        catch {
            // Removed mid-scan
        }
    }
    if (debug)
        console.error(`[session-watcher] following ${files.size} existing files`);
    schedule();
    return {
        close() {
            closed = true;
            if (timer)
                clearTimeout(timer);
        }
    };
}
