import { homedir } from 'node:os';
import { join } from 'node:path';

export const runtimeDir = (browser) => join(homedir(), 'Library/Caches/cdp-browser', browser);
