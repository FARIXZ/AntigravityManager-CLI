import fs from 'fs/promises';
import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import os from 'os';

const DATA_DIR = '.antigravity_tools';
const ACCOUNTS_INDEX = 'accounts.json';
const ACCOUNTS_DIR = 'accounts';
const CONFIG_FILE = 'gui_config.json';

export function getDataDir() {
  const envPath = process.env.ABV_DATA_DIR;
  if (envPath && envPath.trim() !== '') {
    if (!existsSync(envPath)) {
      mkdirSync(envPath, { recursive: true });
    }
    return envPath;
  }

  const homedir = os.homedir();
  const dataDir = path.join(homedir, DATA_DIR);
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
  }
  return dataDir;
}

export function getAccountsDir() {
  const dataDir = getDataDir();
  const accountsDir = path.join(dataDir, ACCOUNTS_DIR);
  if (!existsSync(accountsDir)) {
    mkdirSync(accountsDir, { recursive: true });
  }
  return accountsDir;
}

export async function loadAccountIndex() {
  const dataDir = getDataDir();
  const indexPath = path.join(dataDir, ACCOUNTS_INDEX);

  if (!existsSync(indexPath)) {
    const recovered = await rebuildIndexFromAccounts();
    await saveAccountIndex(recovered);
    return recovered;
  }

  try {
    const raw = await fs.readFile(indexPath);
    
    // Skip BOM
    let buffer = raw;
    if (raw.length >= 3 && raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) {
      buffer = raw.subarray(3);
    }
    
    // Skip leading NULs
    let startIndex = 0;
    while (startIndex < buffer.length && buffer[startIndex] === 0x00) {
      startIndex++;
    }
    
    const sanitized = buffer.subarray(startIndex).toString('utf8');
    
    if (sanitized.trim() === '') {
      const recovered = await rebuildIndexFromAccounts();
      await saveAccountIndex(recovered);
      return recovered;
    }

    return JSON.parse(sanitized);
  } catch (e) {
    console.warn('Failed to parse account index. Attempting recovery...', e.message);
    const recovered = await rebuildIndexFromAccounts();
    await saveAccountIndex(recovered);
    return recovered;
  }
}

export async function saveAccountIndex(index) {
  const dataDir = getDataDir();
  const indexPath = path.join(dataDir, ACCOUNTS_INDEX);
  const tempPath = path.join(dataDir, `${ACCOUNTS_INDEX}.tmp.${Date.now()}`);

  try {
    await fs.writeFile(tempPath, JSON.stringify(index, null, 2), 'utf8');
    await fs.rename(tempPath, indexPath);
  } catch (e) {
    if (existsSync(tempPath)) {
      await fs.unlink(tempPath).catch(() => {});
    }
    throw new Error(`Failed to save account index: ${e.message}`);
  }
}

async function rebuildIndexFromAccounts() {
  const accountsDir = getAccountsDir();
  const summaries = [];
  
  if (existsSync(accountsDir)) {
    const files = await fs.readdir(accountsDir);
    for (const file of files) {
      if (file.endsWith('.json')) {
        const accountId = path.basename(file, '.json');
        try {
          const account = await loadAccount(accountId);
          summaries.push({
            id: account.id,
            email: account.email,
            name: account.name || null,
            disabled: account.disabled || false,
            proxy_disabled: account.proxy_disabled || false,
            protected_models: account.protected_models || [],
            created_at: account.created_at,
            last_used: account.last_used
          });
        } catch (e) {
          console.warn(`Failed to recover account ${accountId}: ${e.message}`);
        }
      }
    }
  }

  summaries.sort((a, b) => {
    if (b.last_used !== a.last_used) return b.last_used - a.last_used;
    return a.email.localeCompare(b.email);
  });

  return {
    version: "2.0",
    accounts: summaries,
    current_account_id: summaries.length > 0 ? summaries[0].id : null
  };
}

export async function loadAccount(accountId) {
  const accountsDir = getAccountsDir();
  const accountPath = path.join(accountsDir, `${accountId}.json`);
  const content = await fs.readFile(accountPath, 'utf8');
  return JSON.parse(content);
}

export async function saveAccount(account) {
  const accountsDir = getAccountsDir();
  const accountPath = path.join(accountsDir, `${account.id}.json`);
  const tempPath = path.join(accountsDir, `${account.id}.tmp.${Date.now()}`);

  try {
    await fs.writeFile(tempPath, JSON.stringify(account, null, 2), 'utf8');
    await fs.rename(tempPath, accountPath);
  } catch (e) {
    if (existsSync(tempPath)) {
      await fs.unlink(tempPath).catch(() => {});
    }
    throw new Error(`Failed to save account ${account.id}: ${e.message}`);
  }
}

export async function deleteAccountFiles(accountId) {
  const accountsDir = getAccountsDir();
  const accountPath = path.join(accountsDir, `${accountId}.json`);
  if (existsSync(accountPath)) {
    await fs.unlink(accountPath);
  }
}

export async function listAccounts() {
  const index = await loadAccountIndex();
  const accounts = [];
  for (const summary of index.accounts) {
    try {
      const acc = await loadAccount(summary.id);
      accounts.push(acc);
    } catch (e) {
      // Missing file, maybe warn but skip. Recovery will fix index later.
    }
  }
  return accounts;
}

export async function loadConfig() {
  const dataDir = getDataDir();
  const configPath = path.join(dataDir, CONFIG_FILE);
  if (!existsSync(configPath)) {
    const def = {
      language: "en",
      theme: "system",
      auto_refresh: true,
      refresh_interval: 15,
      auto_sync: false,
      sync_interval: 5
    };
    await saveConfig(def);
    return def;
  }
  const content = await fs.readFile(configPath, 'utf8');
  return JSON.parse(content);
}

export async function saveConfig(config) {
  const dataDir = getDataDir();
  const configPath = path.join(dataDir, CONFIG_FILE);
  await fs.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
}
