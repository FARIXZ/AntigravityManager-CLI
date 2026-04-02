import axios from 'axios';

const QUOTA_API_ENDPOINTS = [
  "https://daily-cloudcode-pa.sandbox.googleapis.com/v1internal:fetchAvailableModels",
  "https://daily-cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels",
  "https://cloudcode-pa.googleapis.com/v1internal:fetchAvailableModels",
];

const CLOUD_CODE_BASE_URL = "https://daily-cloudcode-pa.sandbox.googleapis.com";

const USER_AGENT = "vscode/1.X.X (Antigravity/4.1.31)";

export async function fetchProjectId(accessToken) {
  try {
    const meta = { metadata: { ideType: "ANTIGRAVITY" } };
    const res = await axios.post(`${CLOUD_CODE_BASE_URL}/v1internal:loadCodeAssist`, meta, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT
      },
      timeout: 15000
    });

    const data = res.data;
    let subscriptionTier = data.paidTier?.name || data.paidTier?.id;
    const isIneligible = data.ineligibleTiers && data.ineligibleTiers.length > 0;

    if (!subscriptionTier) {
      if (!isIneligible) {
        subscriptionTier = data.currentTier?.name || data.currentTier?.id;
      } else {
        if (data.allowedTiers) {
          const defaultTier = data.allowedTiers.find(t => t.isDefault);
          if (defaultTier) {
            subscriptionTier = `${defaultTier.name || defaultTier.id} (Restricted)`;
          }
        }
      }
    }

    return { projectId: data.cloudaicompanionProject, subscriptionTier };
  } catch (error) {
    if (error.response?.status === 403) {
        throw new Error('403');
    }
    return { projectId: null, subscriptionTier: null };
  }
}

export async function fetchQuota(accessToken) {
  let projectIdInfo = null;
  try {
    projectIdInfo = await fetchProjectId(accessToken);
  } catch (err) {
    if (err.message === '403') {
        const quotaData = {
          models: [],
          last_updated: Math.floor(Date.now() / 1000),
          is_forbidden: true,
          forbidden_reason: "Account unauthorized (403 Forbidden)",
          subscription_tier: null
        };
        return quotaData;
    }
  }

  const { projectId, subscriptionTier } = projectIdInfo || {};
  const payload = projectId ? { project: projectId } : {};

  let lastError = null;

  for (let i = 0; i < QUOTA_API_ENDPOINTS.length; i++) {
    const epUrl = QUOTA_API_ENDPOINTS[i];
    try {
      const res = await axios.post(epUrl, payload, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT
        },
        timeout: 15000
      });

      const data = res.data;
      const models = [];
      const nowTs = Math.floor(Date.now() / 1000);

      for (const [name, info] of Object.entries(data.models || {})) {
        if (info.quotaInfo) {
          let percentage = 0;
          if (info.quotaInfo.remainingFraction != null) {
            percentage = Math.floor(info.quotaInfo.remainingFraction * 100);
          }

          if (name.startsWith('gemini') || name.startsWith('claude') || name.startsWith('gpt') || name.startsWith('image') || name.startsWith('imagen')) {
            models.push({
              name,
              percentage,
              reset_time: info.quotaInfo.resetTime || '',
              display_name: info.displayName,
              supports_images: info.supportsImages,
              supports_thinking: info.supportsThinking,
              thinking_budget: info.thinkingBudget,
              recommended: info.recommended,
              max_tokens: info.maxTokens,
              max_output_tokens: info.maxOutputTokens
            });
          }
        }
      }

      const quotaData = {
        models,
        last_updated: nowTs,
        is_forbidden: false,
        forbidden_reason: null,
        subscription_tier: subscriptionTier || null,
        model_forwarding_rules: {}
      };

      if (data.deprecatedModelIds) {
        for (const [oldId, dInfo] of Object.entries(data.deprecatedModelIds)) {
          quotaData.model_forwarding_rules[oldId] = dInfo.newModelId;
        }
      }

      return quotaData;

    } catch (err) {
      if (err.response?.status === 403) {
        return {
          models: [],
          last_updated: Math.floor(Date.now() / 1000),
          is_forbidden: true,
          forbidden_reason: "Account unauthorized (403 Forbidden)",
          subscription_tier: subscriptionTier || null
        };
      }

      lastError = err;
      // continue to next endpoint
    }
  }

  throw lastError || new Error("Failed to fetch quota from all endpoints");
}
