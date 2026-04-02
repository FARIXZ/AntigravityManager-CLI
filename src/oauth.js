import axios from 'axios';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import os from 'os';
import { exec } from 'child_process';

const CLIENT_ID = "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
const CLIENT_SECRET = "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";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";

const USER_AGENT = "vscode/1.X.X (Antigravity/4.1.31)";

export function getAuthUrl(redirectUri, state) {
  const scopes = [
    "https://www.googleapis.com/auth/cloud-platform",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/cclog",
    "https://www.googleapis.com/auth/experimentsandconfigs"
  ].join(" ");

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: state
  });

  return `${AUTH_URL}?${params.toString()}`;
}

export async function exchangeCode(code, redirectUri) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    code: code,
    redirect_uri: redirectUri,
    grant_type: "authorization_code"
  });

  const res = await axios.post(TOKEN_URL, params.toString(), {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT
    }
  });

  return res.data;
}

export async function refreshAccessToken(refreshToken) {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: "refresh_token"
  });

  const res = await axios.post(TOKEN_URL, params.toString(), {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT
    }
  });

  return res.data;
}

export async function getUserInfo(accessToken) {
  const res = await axios.get(USERINFO_URL, {
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'User-Agent': USER_AGENT
    }
  });

  const data = res.data;
  let displayName = data.name;
  if (!displayName) {
    if (data.given_name && data.family_name) displayName = `${data.given_name} ${data.family_name}`;
    else if (data.given_name) displayName = data.given_name;
    else if (data.family_name) displayName = data.family_name;
  }
  return {
    email: data.email,
    name: displayName || null
  };
}

export function openBrowser(url) {
  const platform = os.platform();
  let cmd;
  if (platform === 'win32') {
    cmd = `start "" "${url}"`;
  } else if (platform === 'darwin') {
    cmd = `open "${url}"`;
  } else {
    cmd = `xdg-open "${url}"`;
  }
  exec(cmd);
}

export function performOAuthLogin() {
  return new Promise((resolve, reject) => {
    const app = express();
    const port = 8080; // Assuming 8080 is common, wait if it in use find available one
    const redirectUri = `http://localhost:${port}/callback`;
    const state = uuidv4();

    let server;
    app.get('/callback', async (req, res) => {
      const code = req.query.code;
      const returnedState = req.query.state;

      if (!code || returnedState !== state) {
        res.send('Authentication failed! You can close this window.');
        server.close();
        return reject(new Error('Invalid state or code'));
      }

      try {
        const tokenData = await exchangeCode(code, redirectUri);
        const userInfo = await getUserInfo(tokenData.access_token);
        res.send(`
          <html><body>
            <h2>Authentication Successful!</h2>
            <p>Welcome, ${userInfo.email}. You can now close this browser window and return to the CLI.</p>
          </body></html>
        `);
        server.close();
        resolve({ tokenData, userInfo });
      } catch (e) {
        res.send('Failed to exchange code. You can close this window.');
        server.close();
        reject(e);
      }
    });

    server = app.listen(port, () => {
      const url = getAuthUrl(redirectUri, state);
      console.log(`\nPlease log in via your browser. If it doesn't open automatically, click this link:\n${url}\n`);
      openBrowser(url);
    });

    server.on('error', (err) => {
        reject(err);
    });
  });
}
