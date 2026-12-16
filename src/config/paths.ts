import os from 'node:os';
import path from 'node:path';

/**
 * Resolve the platform-appropriate configuration directory for DealPortrait CLI credentials.
 */
export function getConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = (env.DEALPORTRAIT_CONFIG_DIR || '').trim();
  if (override) {
    return path.resolve(override);
  }

  if (process.platform === 'win32') {
    const appData = (env.APPDATA || '').trim();
    if (appData) {
      return path.join(appData, 'dealportrait');
    }
    return path.join(os.homedir(), 'AppData', 'Roaming', 'dealportrait');
  }

  const xdgConfig = (env.XDG_CONFIG_HOME || '').trim();
  if (xdgConfig) {
    return path.join(xdgConfig, 'dealportrait');
  }
  return path.join(os.homedir(), '.config', 'dealportrait');
}

export function getCredentialsPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(getConfigDir(env), 'credentials.json');
}
