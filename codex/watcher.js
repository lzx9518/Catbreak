#!/usr/bin/env node
"use strict";
/**
 * Codex Watcher for Cat Break
 *
 * Long-lived process that follows Codex session files and writes pet status updates to
 * ~/.cat-break. Started and stopped by the desktop app when ~/.codex/ exists.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.APPROVAL_GRACE_MS = void 0;
exports.createEventHandler = createEventHandler;
const status_writer_1 = require("../lib/status-writer");
const session_watcher_1 = require("./session-watcher");
const event_mapper_1 = require("./event-mapper");
const debug = !!process.env.COMPANION_DEBUG;
/**
 * A command that asks for extra permission may already be allowed by a saved rule, and the
 * session file doesn't say which. Only when it hasn't returned after this long is the user
 * most likely being asked, so only then report "waiting".
 */
exports.APPROVAL_GRACE_MS = 10_000;
function createEventHandler() {
    const usageBySession = new Map();
    const approvalTimers = new Map();
    function write(sessionId, status, action) {
        const usage = usageBySession.get(sessionId);
        if (debug)
            console.error(`[watcher] ${sessionId} -> ${status}: ${action}`);
        (0, status_writer_1.writeSessionStatus)(sessionId, 'codex', status, action, usage).catch((err) => {
            console.error(`[watcher] writeSessionStatus failed:`, err);
        });
        // Also write legacy status.json for backward compat
        (0, status_writer_1.writeStatus)(status, action, usage ?? null).catch((err) => {
            console.error(`[watcher] writeStatus failed:`, err);
        });
    }
    return function handleEvent(entry, sessionFile) {
        const sessionId = (0, status_writer_1.sessionIdFromPath)(sessionFile);
        // A new session starts with session_meta; clear usage for this session.
        if (entry.type === 'session_meta')
            usageBySession.delete(sessionId);
        const usage = (0, event_mapper_1.extractUsageFromEntry)(entry);
        if (usage)
            usageBySession.set(sessionId, usage);
        // Mirror Codex's rate limits to usage.json so the badge can render.
        const rateSnapshot = (0, event_mapper_1.extractRateLimitsFromEntry)(entry);
        if (rateSnapshot) {
            (0, status_writer_1.writeUsage)(rateSnapshot).catch((err) => {
                console.error(`[watcher] writeUsage failed:`, err);
            });
        }
        const update = (0, event_mapper_1.mapCodexEvent)(entry);
        if (!update)
            return;
        clearTimeout(approvalTimers.get(sessionId));
        approvalTimers.delete(sessionId);
        if (update.status === 'waiting') {
            write(sessionId, 'working', '在跑命令…');
            approvalTimers.set(sessionId, setTimeout(() => {
                approvalTimers.delete(sessionId);
                write(sessionId, 'waiting', update.action);
            }, exports.APPROVAL_GRACE_MS));
            return;
        }
        // A finished session stays in sessions.json as "done", like Claude Code's: removing it
        // right away would hide the ending from the app, which is what calls the user back.
        write(sessionId, update.status, update.action);
    };
}
async function main() {
    const watcher = await (0, session_watcher_1.watchSessions)(createEventHandler());
    const stop = () => {
        watcher.close();
        process.exit(0);
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    // Don't outlive the app if it crashes or is force-quit.
    const parent = process.ppid;
    setInterval(() => { if (process.ppid !== parent)
        stop(); }, 5_000);
}
if (typeof require !== 'undefined' && require.main === module) {
    main().catch((err) => {
        console.error('Codex watcher error:', err);
        process.exit(1);
    });
}
