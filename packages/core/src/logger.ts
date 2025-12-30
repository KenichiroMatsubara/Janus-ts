
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export class Logger {
    private logFilePath: string;

    constructor(baseDir: string = 'logs') {
        const date = new Date();
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        const dateStr = `${year}-${month}-${day}`;
        const fileName = `${dateStr}-log.txt`;

        // If baseDir is relative, resolve it relative to the process CWD or a fixed location?
        // User workspace: /home/matsubara/デスクトップ/programs/vscode-extensions/Janus-ts
        // Let's try to find a good absolute path.
        // For VSCode extensions, maybe we should default to a 'logs' folder in the CWD if it looks like a project root.

        // Ensure directory exists
        const absoluteBaseDir = path.resolve(process.cwd(), baseDir);
        if (!fs.existsSync(absoluteBaseDir)) {
            try {
                fs.mkdirSync(absoluteBaseDir, { recursive: true });
            } catch (e) {
                console.error(`Failed to create log directory: ${absoluteBaseDir}`, e);
            }
        }

        this.logFilePath = path.join(absoluteBaseDir, fileName);
    }

    public log(...args: any[]): void {
        const timestamp = new Date().toISOString();
        const message = args.map(arg =>
            typeof arg === 'object' ? JSON.stringify(arg) : String(arg)
        ).join(' ');
        const logLine = `[${timestamp}] ${message}\n`;
        try {
            fs.appendFileSync(this.logFilePath, logLine);
        } catch (e) {
            // Fallback to console if file write fails
            console.error('Failed to write to log file', e);
        }
    }

    public getLogPath(): string {
        return this.logFilePath;
    }
}
