import os from 'os';
import path from 'path';

// Get Antigravity Data Directory depending on OS
export function getStorageDir() {
  const platform = os.platform();
  const home = os.homedir();
  
  if (platform === 'win32') {
    const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appdata, 'Antigravity', 'User', 'globalStorage');
  } 
  
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'Antigravity', 'User', 'globalStorage');
  }
  
  // linux
  return path.join(home, '.config', 'Antigravity', 'User', 'globalStorage');
}

export function getStorageJsonPath() {
  return path.join(getStorageDir(), 'storage.json');
}

export function getStateDbPath() {
  return path.join(getStorageDir(), 'state.vscdb');
}
