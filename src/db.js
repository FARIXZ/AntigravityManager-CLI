import fs from 'fs';
import Database from 'better-sqlite3';
import { getStateDbPath } from './paths.js';
import * as pb from './protobuf.js';

export function injectToken(accessToken, refreshToken, expiry, email, isGcpTos, projectId) {
  const dbPath = getStateDbPath();
  
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Database not found at ${dbPath}. Please run Antigravity at least once.`);
  }

  const db = new Database(dbPath);
  let successModes = [];

  try {
    // 1. Try new format (>= 1.16.5)
    try {
      const oauthInfo = pb.createOauthInfo(accessToken, refreshToken, expiry, isGcpTos);
      const outerB64 = pb.createUnifiedStateEntry("oauthTokenInfoSentinelKey", oauthInfo);
      
      db.prepare(`INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)`).run(
        "antigravityUnifiedStateSync.oauthToken", outerB64
      );

      const userStatusPayload = pb.createMinimalUserStatusPayload(email);
      const userStatusB64 = pb.createUnifiedStateEntry("userStatusSentinelKey", userStatusPayload);
      db.prepare(`INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)`).run(
        "antigravityUnifiedStateSync.userStatus", userStatusB64
      );

      if (projectId && projectId.trim().length > 0) {
        const prefPayload = pb.createStringValuePayload(projectId.trim());
        const prefB64 = pb.createUnifiedStateEntry("enterpriseGcpProjectId", prefPayload);
        db.prepare(`INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)`).run(
          "antigravityUnifiedStateSync.enterprisePreferences", prefB64
        );
      } else {
        db.prepare(`DELETE FROM ItemTable WHERE key = ?`).run(
          "antigravityUnifiedStateSync.enterprisePreferences"
        );
      }
      
      successModes.push("New Format");
    } catch (e) {
      console.error("New format injection error:", e);
    }

    // 2. Try old format (< 1.16.5)
    try {
      const stmt = db.prepare(`SELECT value FROM ItemTable WHERE key = ?`);
      const row = stmt.get("jetskiStateSync.agentManagerInitState");
      
      if (row) {
        const blob = Buffer.from(row.value, 'base64');
        let cleanData = pb.removeField(blob, 1); // remove UserID
        cleanData = pb.removeField(cleanData, 2); // remove email
        cleanData = pb.removeField(cleanData, 6); // remove oauth
        
        const newEmailField = pb.createEmailField(email);
        const newOauthField = pb.createOldFormatOauthField(accessToken, refreshToken, expiry);
        
        const finalData = Buffer.concat([cleanData, newEmailField, newOauthField]);
        const finalB64 = finalData.toString('base64');
        
        db.prepare(`UPDATE ItemTable SET value = ? WHERE key = ?`).run(
          finalB64, "jetskiStateSync.agentManagerInitState"
        );
        successModes.push("Old Format");
      }
    } catch(e) {
      // old format error is fine if new format worked
    }

    if (successModes.length === 0) {
      throw new Error("Injection failed in both old and new format schemas.");
    }

    // 3. Set onboarding flag for both formats
    db.prepare(`INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)`).run(
      "antigravityOnboarding", "true"
    );

  } finally {
    db.close();
  }

  return successModes.join(" & ");
}
