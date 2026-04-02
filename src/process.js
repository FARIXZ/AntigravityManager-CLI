import os from 'os';
import path from 'path';
import fs from 'fs';
import { exec, spawn } from 'child_process';

export function killAntigravity() {
  return new Promise((resolve) => {
    const platform = os.platform();
    let cmd = '';

    if (platform === 'win32') {
      cmd = 'taskkill /IM antigravity.exe /F /T';
    } else {
      cmd = 'pkill -9 -i antigravity || killall -9 -i antigravity';
    }

    exec(cmd, () => {
      setTimeout(resolve, 500); // Give it some time to cleanup
    });
  });
}

export function startAntigravity() {
  const platform = os.platform();
  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const paths = [
      path.join(localAppData, 'Programs', 'antigravity', 'Antigravity.exe'),
      path.join(localAppData, 'Programs', 'cursor', 'Cursor.exe'),
    ];

    let foundPath = null;
    for (const p of paths) {
      if (fs.existsSync(p)) {
        foundPath = p;
        break;
      }
    }

    if (foundPath) {
      spawn(foundPath, [], { detached: true, stdio: 'ignore' }).unref();
      return true;
    } else {
      spawn('antigravity', [], { detached: true, shell: true, stdio: 'ignore' }).unref();
      return true;
    }
  } else if (platform === 'darwin') {
    exec('open -a Antigravity || open -a Cursor');
    return true;
  } else {
    spawn('antigravity', [], { detached: true, shell: true, stdio: 'ignore' }).unref();
    return true;
  }
}
