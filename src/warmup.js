import fs from 'fs';
import path from 'path';
import axios from 'axios';
import chalk from 'chalk';
import { listAccounts, saveAccount } from './storage.js';
import { fetchQuota } from './quota.js';
import { refreshAccessToken } from './oauth.js';

const WARMUP_HISTORY_FILE = path.join(process.cwd(), 'data', 'warmup_history.json');
const COOLDOWN_SECONDS = 14400; // 4 hours

function loadHistory() {
  if (!fs.existsSync(WARMUP_HISTORY_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(WARMUP_HISTORY_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveHistory(history) {
  const dir = path.dirname(WARMUP_HISTORY_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(WARMUP_HISTORY_FILE, JSON.stringify(history, null, 2), 'utf8');
}

export async function warmUpAllAccounts() {
  console.log(chalk.blue('Starting smart warmup check for all active accounts...'));
  
  const accounts = await listAccounts();
  const validAccounts = accounts.filter(a => !a.disabled && !a.is_forbidden);
  
  if (validAccounts.length === 0) {
    console.log(chalk.yellow('No active accounts available for warmup.'));
    return;
  }

  const history = loadHistory();
  const nowTs = Math.floor(Date.now() / 1000);
  let successCount = 0;
  let skippedCount = 0;

  for (const account of validAccounts) {
    let accessToken = account.token.access_token;

    if (nowTs > account.token.expiry_timestamp - 300 && account.token.refresh_token) {
      try {
        const newToken = await refreshAccessToken(account.token.refresh_token);
        account.token.access_token = newToken.access_token;
        if (newToken.refresh_token) account.token.refresh_token = newToken.refresh_token;
        account.token.expiry_timestamp = nowTs + newToken.expires_in;
        accessToken = account.token.access_token;
        await saveAccount(account);
      } catch (e) {
        console.log(chalk.red(`Failed to refresh token for ${account.email}: ${e.message}`));
        continue;
      }
    }

    try {
      const quota = await fetchQuota(accessToken);
      if (quota.is_forbidden) {
        account.disabled = true;
        account.disabled_reason = "Warmup: 403 Forbidden";
        await saveAccount(account);
        console.log(chalk.red(`[Warmup] ${account.email} is forbidden. Disabled.`));
        continue;
      }

      for (const model of quota.models) {
        if (model.percentage >= 100) {
          const historyKey = `${account.email}:${model.name}:100`;
          const lastWarmup = history[historyKey] || 0;
          
          if (nowTs - lastWarmup < COOLDOWN_SECONDS) {
            skippedCount++;
            continue;
          }

          console.log(chalk.cyan(`[Warmup] Model ${model.name} for ${account.email} is at 100%. Warming up...`));
          
          try {
            // Send a lightweight ping/warmup request directly to Google APIs
            // Note: In Node CLI we bypass the local proxy and perform a direct request
            await axios.post('https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:loadCodeAssist', 
              { metadata: { ideType: "ANTIGRAVITY" } },
              {
                headers: {
                  'Authorization': `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                  'User-Agent': 'Go-http-client/2.0'
                },
                timeout: 10000
              }
            );
            
            console.log(chalk.green(`[Warmup] ✓ Successfully warmed up ${model.name}`));
            history[historyKey] = nowTs;
            successCount++;
          } catch (apiErr) {
            console.log(chalk.red(`[Warmup] ✗ Failed to warmup ${model.name}: ${apiErr.message}`));
          }
        }
      }
    } catch (e) {
      console.log(chalk.red(`[Warmup] Error checking quota for ${account.email}: ${e.message}`));
    }
  }

  saveHistory(history);
  console.log(chalk.green(`\nWarmup task completed: ${successCount} successful, ${skippedCount} skipped (cooldown).`));
}
