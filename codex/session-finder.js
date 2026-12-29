"use strict";
/**
 * Finds Codex session files.
 *
 * Codex (CLI and desktop app) writes each thread to
 * ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl and keeps appending to that file when an
 * old thread is resumed, so every file matters, not just today's.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SESSIONS_DIR = exports.CODEX_HOME = void 0;
exports.listSessionFiles = listSessionFiles;
const promises_1 = require("fs/promises");
const path_1 = require("path");
const os_1 = require("os");
exports.CODEX_HOME = (0, path_1.join)((0, os_1.homedir)(), '.codex');
exports.SESSIONS_DIR = (0, path_1.join)(exports.CODEX_HOME, 'sessions');
async function numericDirs(dir) {
    try {
        return (await (0, promises_1.readdir)(dir)).filter((name) => /^\d+$/.test(name)).map((name) => (0, path_1.join)(dir, name));
    }
    catch {
        return [];
    }
}
/** All rollout files under the sessions directory. Empty when it doesn't exist (yet). */
async function listSessionFiles(root = exports.SESSIONS_DIR) {
    const found = [];
    for (const year of await numericDirs(root)) {
        for (const month of await numericDirs(year)) {
            for (const day of await numericDirs(month)) {
                try {
                    for (const file of await (0, promises_1.readdir)(day)) {
                        if (file.startsWith('rollout-') && file.endsWith('.jsonl'))
                            found.push((0, path_1.join)(day, file));
                    }
                }
                catch {
                    // Directory vanished mid-scan
                }
            }
        }
    }
    return found;
}
