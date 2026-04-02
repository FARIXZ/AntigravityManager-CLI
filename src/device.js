import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { getStorageJsonPath } from './paths.js';

function randomHex(length) {
  let result = '';
  const characters = '0123456789abcdef';
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}

function newStandardMachineId() {
  let id = '';
  const template = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx';
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    if (ch === '-' || ch === '4') {
      id += ch;
    } else if (ch === 'x') {
      id += Math.floor(Math.random() * 16).toString(16);
    } else if (ch === 'y') {
      id += (Math.floor(Math.random() * 4) + 8).toString(16);
    }
  }
  return id;
}

export function generateProfile() {
  return {
    machineId: `auth0|user_${randomHex(32)}`,
    macMachineId: newStandardMachineId(),
    devDeviceId: uuidv4(),
    sqmId: `{${uuidv4().toUpperCase()}}`
  };
}

export function applyDeviceProfile(profile) {
  const file = getStorageJsonPath();
  if (!fs.existsSync(file)) {
    throw new Error(`Device config not found at ${file}. Close the IDE and start it once first.`);
  }

  // Backup
  const backupFile = `${file}.backup_${Date.now()}`;
  fs.copyFileSync(file, backupFile);

  // Read
  const content = fs.readFileSync(file, 'utf8');
  const json = JSON.parse(content);
  
  if (!json.telemetry || typeof json.telemetry !== 'object') {
    json.telemetry = {};
  }

  // Nested format
  json.telemetry.machineId = profile.machineId;
  json.telemetry.macMachineId = profile.macMachineId;
  json.telemetry.devDeviceId = profile.devDeviceId;
  json.telemetry.sqmId = profile.sqmId;

  // Root flat format (compatible)
  json['telemetry.machineId'] = profile.machineId;
  json['telemetry.macMachineId'] = profile.macMachineId;
  json['telemetry.devDeviceId'] = profile.devDeviceId;
  json['telemetry.sqmId'] = profile.sqmId;

  // Storage Service ID
  json['storage.serviceMachineId'] = profile.devDeviceId;

  // Write
  fs.writeFileSync(file, JSON.stringify(json, null, 2), 'utf8');
  
  return backupFile;
}

export function randomizeDeviceIds() {
  const profile = generateProfile();
  const backupFile = applyDeviceProfile(profile);
  return { profile, backupFile };
}
