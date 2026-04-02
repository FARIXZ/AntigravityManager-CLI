#!/usr/bin/env node

import { select, confirm } from '@inquirer/prompts';
import chalk from 'chalk';
import Table from 'cli-table3';
import { v4 as uuidv4 } from 'uuid';

import { loadAccountIndex, saveAccountIndex, loadAccount, saveAccount, deleteAccountFiles, listAccounts } from './storage.js';
import { performOAuthLogin, refreshAccessToken } from './oauth.js';
import { fetchQuota } from './quota.js';
import { killAntigravity, startAntigravity } from './process.js';
import { randomizeDeviceIds, applyDeviceProfile, generateProfile } from './device.js';
import { injectToken } from './db.js';
import { warmUpAllAccounts } from './warmup.js';

async function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clearScreen() {
  process.stdout.write('\x1Bc');
}

async function renderHeader() {
  const accent = chalk.cyan;
  const dim = chalk.gray;
  console.log(accent('\n    █████╗  ██████╗         ██████╗██╗     ██╗ '));
  console.log(accent('   ██╔══██╗██╔════╝        ██╔════╝██║     ██║ '));
  console.log(accent('   ███████║██║  ███╗ █████╗██║     ██║     ██║ '));
  console.log(dim('   ██╔══██║██║   ██║ ╚════╝██║     ██║     ██║ '));
  console.log(dim('   ██║  ██║╚██████╔╝       ╚██████╗███████╗██║ '));
  console.log(dim('   ╚═╝  ╚═╝ ╚═════╝         ╚═════╝╚══════╝╚═╝ '));
  console.log();
  console.log(dim('   ─────────────── CLI MANAGER ───────────────\n'));
}

async function showDashboard() {
  while (true) {
    clearScreen();
    await renderHeader();

    const accounts = await listAccounts();
    if (accounts.length === 0) {
      console.log(chalk.yellow('No accounts added yet.'));
      await confirm({ message: 'Press Enter to return to Main Menu', default: true });
      return;
    }

    function formatTimeRemaining(dateStr) {
      if (!dateStr) return '';
      const diffMs = new Date(dateStr).getTime() - Date.now();
      if (diffMs <= 0) return '0h';
      const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
      if (diffHrs >= 24) {
        const diffDays = Math.floor(diffHrs / 24);
        const remHrs = diffHrs % 24;
        return `${diffDays}d ${remHrs}h`;
      } else {
        const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        return `${diffHrs}h ${diffMins}m`;
      }
    }

    const table = new Table({
      head: [
        chalk.white.bold('Status'),
        chalk.white.bold('Email'),
        chalk.white.bold('Tier'),
        chalk.white.bold('Flash (R)'),
        chalk.white.bold('Pro (R)'),
        chalk.white.bold('Claude (R)')
      ],
      colWidths: [8, 26, 14, 16, 16, 16],
      style: {
        head: ['cyan'],
        border: ['gray'],
      }
    });

    for (const account of accounts) {
      let status = chalk.green('OK');
      if (account.disabled || account.is_forbidden) status = chalk.red('X');

      // Default stats if empty
      let flash = '-', pro = '-', claude = '-';

      if (account.quota && account.quota.models) {
        for (const m of account.quota.models) {
          let disp = `${m.percentage}%`;
          if (m.reset_time) {
            const rt = formatTimeRemaining(m.reset_time);
            if (rt) disp += ` (${rt})`;
          }

          if (m.name.includes('flash')) flash = disp;
          else if (m.name.includes('gemini') && m.name.includes('pro')) pro = disp;
          else if (m.name.includes('claude')) claude = disp;
        }
      }

      const tier = account.quota?.subscription_tier ? account.quota.subscription_tier : 'Unknown';
      table.push([status, account.email, tier, flash, pro, claude]);
    }

    console.log(table.toString());
    console.log();

    const action = await select({
      message: 'Dashboard Options',
      choices: [
        { name: 'Inject Token into IDE', value: 'inject' },
        { name: 'Run Smart Warmup', value: 'warmup' },
        { name: 'Back to Main Menu', value: 'back' },
      ],
    });

    if (action === 'back') break;
    
    if (action === 'warmup') {
      await warmUpAllAccounts();
      await delay(3000);
      continue;
    }

    if (action === 'inject') {
      const validAccounts = accounts.filter((a) => !a.disabled);
      if (validAccounts.length === 0) {
        console.log(chalk.yellow('\nNo active accounts available to inject. Add one in Account Management.'));
        await delay(3000);
        continue;
      }

      const accountId = await select({
        message: 'Select account to inject into IDE:',
        choices: [...validAccounts.map((a) => ({ name: a.email, value: a.id })), { name: 'Cancel', value: 'cancel' }],
      });

      if (accountId !== 'cancel') {
        const acc = await loadAccount(accountId);
        console.log(chalk.blue('Closing IDE processes gracefully...'));
        await killAntigravity();
        try {
          const modes = injectToken(acc.token.access_token, acc.token.refresh_token, acc.token.expiry_timestamp, acc.email, true, null);
          console.log(chalk.green(`\nSuccessfully injected ${acc.email} into IDE!`));
          console.log(chalk.cyan(`DB Injection strategy hit: ${modes}`));
          console.log(chalk.blue('Restarting IDE...'));
          startAntigravity();
        } catch (e) {
          console.log(chalk.red(`\nInjection failed: ${e.message}`));
        }
        await delay(3000);
      }
    }
  }
}

async function manageAccounts() {
  while (true) {
    clearScreen();
    await renderHeader();

    const index = await loadAccountIndex();
    const action = await select({
      message: `Account Management (Current: ${index.current_account_id ? index.accounts.find(a => a.id === index.current_account_id)?.email || 'None' : 'None'})`,
      choices: [
        { name: 'Switch Active Account', value: 'switch' },
        { name: 'Add Account (OAuth)', value: 'add' },
        { name: 'Delete Account', value: 'delete' },
        { name: 'Back to Main Menu', value: 'back' },
      ],
    });

    if (action === 'back') break;

    if (action === 'switch') {
      if (index.accounts.length === 0) {
        console.log(chalk.yellow('\nNo accounts to switch to.'));
        await delay(2000);
        continue;
      }

      const accountId = await select({
        message: 'Select account to switch to and inject:',
        choices: [...index.accounts.map((a) => ({ name: a.email, value: a.id })), { name: 'Cancel', value: 'cancel' }],
      });

      if (accountId !== 'cancel') {
        index.current_account_id = accountId;
        await saveAccountIndex(index);

        const acc = await loadAccount(accountId);
        if (!acc.device_profile) {
          acc.device_profile = generateProfile();
          await saveAccount(acc);
        }

        console.log(chalk.blue('\nClosing IDE processes gracefully...'));
        await killAntigravity();
        try {
          applyDeviceProfile(acc.device_profile);
          console.log(chalk.green(`Applied Hardware Profile for ${acc.email}`));

          const modes = injectToken(acc.token.access_token, acc.token.refresh_token, acc.token.expiry_timestamp, acc.email, true, null);
          console.log(chalk.green(`Successfully injected ${acc.email} SQL Tokens!`));
          console.log(chalk.cyan(`DB Injection strategy hit: ${modes}`));

          console.log(chalk.blue('Restarting IDE...'));
          startAntigravity();
        } catch (e) {
          console.log(chalk.red(`\nSwitch failed: ${e.message}`));
        }
        await delay(3000);
      }
    }

    if (action === 'add') {
      console.log(chalk.blue('\nInitiating OAuth flow...'));
      try {
        const { tokenData, userInfo } = await performOAuthLogin();

        let existing = index.accounts.find((a) => a.email === userInfo.email);
        if (existing) {
          console.log(chalk.yellow(`\nAccount ${userInfo.email} is already in the system.`));
          await delay(2000);
          continue;
        }

        const accountId = uuidv4();
        const account = {
          id: accountId,
          email: userInfo.email,
          name: userInfo.name,
          disabled: false,
          created_at: Math.floor(Date.now() / 1000),
          last_used: Math.floor(Date.now() / 1000),
          token: {
            access_token: tokenData.access_token,
            refresh_token: tokenData.refresh_token,
            expiry_timestamp: Math.floor(Date.now() / 1000) + tokenData.expires_in,
            email: userInfo.email,
          },
          quota: {
            models: [],
            last_updated: 0,
          },
        };

        // Initial Quota fetch
        console.log(chalk.cyan('\nFetching initial quota information...'));
        try {
          const quota = await fetchQuota(tokenData.access_token);
          account.quota = quota;
        } catch (e) {
          console.log(chalk.red(`Failed to fetch quota: ${e.message}`));
        }

        await saveAccount(account);

        index.accounts.push({
          id: account.id,
          email: account.email,
          name: account.name,
          disabled: false,
          created_at: account.created_at,
          last_used: account.last_used,
        });
        if (!index.current_account_id) index.current_account_id = account.id;

        await saveAccountIndex(index);
        console.log(chalk.green(`\nSuccessfully added ${userInfo.email}!`));
        await delay(2000);
      } catch (err) {
        console.log(chalk.red(`\nAuthentication failed: ${err.message}`));
        await delay(3000);
      }
    }

    if (action === 'delete') {
      if (index.accounts.length === 0) {
        console.log(chalk.yellow('\nNo accounts to delete.'));
        await delay(2000);
        continue;
      }

      const accountId = await select({
        message: 'Select an account to delete:',
        choices: [...index.accounts.map((a) => ({ name: a.email, value: a.id })), { name: 'Cancel', value: 'cancel' }],
      });

      if (accountId !== 'cancel') {
        const confirmed = await confirm({ message: 'Are you sure you want to delete this account?' });
        if (confirmed) {
          index.accounts = index.accounts.filter((a) => a.id !== accountId);
          if (index.current_account_id === accountId) {
            index.current_account_id = index.accounts.length > 0 ? index.accounts[0].id : null;
          }
          await saveAccountIndex(index);
          await deleteAccountFiles(accountId);
          console.log(chalk.green('\nAccount deleted successfully.'));
          await delay(2000);
        }
      }
    }
  }
}

async function refreshAllQuotas() {
  clearScreen();
  await renderHeader();
  console.log(chalk.blue('Refreshing quotas for all active accounts...\n'));

  const accounts = await listAccounts();
  let successCount = 0;

  for (const account of accounts) {
    if (account.disabled) continue;

    console.log(chalk.cyan(`Refreshing ${account.email}...`));

    // Check if token needs refresh
    const now = Math.floor(Date.now() / 1000);
    let accessToken = account.token.access_token;

    if (now > account.token.expiry_timestamp - 300) {
      // 5 min skew
      if (account.token.refresh_token) {
        try {
          console.log(chalk.gray(`  Token near expiry, refreshing via Google...`));
          const newToken = await refreshAccessToken(account.token.refresh_token);
          account.token.access_token = newToken.access_token;
          if (newToken.refresh_token) account.token.refresh_token = newToken.refresh_token;
          account.token.expiry_timestamp = now + newToken.expires_in;
          accessToken = account.token.access_token;
        } catch (e) {
          console.log(chalk.red(`  Failed to refresh token: ${e.message}`));
          continue;
        }
      }
    }

    try {
      const quota = await fetchQuota(accessToken);
      account.quota = quota;

      if (quota.is_forbidden) {
        account.disabled = true;
        account.disabled_reason = quota.forbidden_reason;
        console.log(chalk.red(`  Account forbidden (403). Disabled.`));

        // Sync index
        const idx = await loadAccountIndex();
        const summary = idx.accounts.find((a) => a.id === account.id);
        if (summary) {
          summary.disabled = true;
          await saveAccountIndex(idx);
        }
      } else {
        successCount++;
        console.log(chalk.green(`  Done.`));
      }

      await saveAccount(account);
    } catch (e) {
      console.log(chalk.red(`  Error fetching quota: ${e.message}`));
    }
  }

  console.log(chalk.green(`\nRefresh complete! Safely refreshed ${successCount} accounts.`));
  console.log();
  await confirm({ message: 'Press Enter to return to Main Menu', default: true });
}

async function ideIntegration() {
  while (true) {
    clearScreen();
    await renderHeader();

    const action = await select({
      message: 'IDE Integration (Antigravity/Cursor)',
      choices: [
        { name: 'Randomize Hardware Fingerprints', value: 'randomize' },
        { name: 'Back to Main Menu', value: 'back' },
      ],
    });

    if (action === 'back') break;

    if (action === 'randomize') {
      const ok = await confirm({ message: 'This will close the IDE and randomize your hardware IDs. Continue?' });
      if (ok) {
        console.log(chalk.blue('Closing IDE processes gracefully...'));
        await killAntigravity();
        try {
          const { profile, backupFile } = randomizeDeviceIds();
          console.log(chalk.green(`\nSuccessfully randomized hardware IDs!`));
          console.log(chalk.gray(`Backup saved to: ${backupFile}`));
          console.log(chalk.yellow(`New Machine ID: ${profile.machineId}`));
          console.log(chalk.yellow(`New Dev Device ID: ${profile.devDeviceId}`));
        } catch (e) {
          console.log(chalk.red(`\nFailed to randomize: ${e.message}`));
        }
        await delay(3000);
      }
    }
  }
}

async function mainLoop() {
  while (true) {
    clearScreen();
    await renderHeader();

    const answer = await select({
      message: 'Main Menu',
      choices: [
        { name: 'Dashboard (View Quotas & Inject)', value: 'dashboard' },
        { name: 'Manage Accounts', value: 'manage' },
        { name: 'Refresh All Quotas', value: 'refresh' },
        { name: 'IDE Integration', value: 'ide' },
        { name: 'Exit', value: 'exit' },
      ],
    });

    switch (answer) {
      case 'dashboard':
        await showDashboard();
        break;
      case 'manage':
        await manageAccounts();
        break;
      case 'refresh':
        await refreshAllQuotas();
        break;
      case 'ide':
        await ideIntegration();
        break;
      case 'exit':
        console.log(chalk.green('\nGoodbye!\n'));
        process.exit(0);
    }
  }
}

if (process.argv.includes('--daemon')) {
  console.log(chalk.blue('Running in daemon mode. Smart Warmup will execute every 20 minutes.'));
  warmUpAllAccounts();
  setInterval(() => {
    warmUpAllAccounts();
  }, 20 * 60 * 1000);
} else {
  mainLoop().catch((err) => {
    console.error(chalk.red('\nFatal error:'), err);
    process.exit(1);
  });
}
