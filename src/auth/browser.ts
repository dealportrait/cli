import { spawn } from 'node:child_process';

/**
 * Open a URL in the user's default browser without passing shell metacharacters through cmd.exe.
 */
export function openUrlInBrowser(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      let command: string;
      let args: string[];

      if (process.platform === 'win32') {
        command = 'rundll32.exe';
        args = ['url.dll,FileProtocolHandler', url];
      } else if (process.platform === 'darwin') {
        command = 'open';
        args = [url];
      } else {
        command = 'xdg-open';
        args = [url];
      }

      const child = spawn(command, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });

      let settled = false;
      child.once('error', () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      });
      child.unref();
      setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(true);
        }
      }, 150);
    } catch {
      resolve(false);
    }
  });
}
