
const { Client, RichPresence, CustomStatus } = require('discord.js-selfbot-v13');

let rpcClient = null;
let currentConfig = {};
let currentToken = "";

module.exports = {
  async apply(newConfig, token, logFn) {
    currentConfig = newConfig;
    
    if (!rpcClient || currentToken !== token) {
      currentToken = token;
      if (rpcClient) {
        try { rpcClient.destroy(); } catch (e) {}
      }
      
      rpcClient = new Client();
      
      rpcClient.on('ready', async () => {
        logFn(`[RPC] Успешный вход: ${rpcClient.user.username}`);
        await setStatus(logFn);
      });

      rpcClient.on('error', (err) => logFn(`[RPC] Ошибка: ${err.message}`));
      
      try {
        await rpcClient.login(token);
      } catch (e) {
        logFn(`[RPC] Неверный токен: ${e.message}`);
        return { ok: false, error: e.message };
      }
    } else {
      if (rpcClient.user) {
        await setStatus(logFn);
      }
    }
    
    return { ok: true };
  },

  destroy() {
    if (rpcClient) {
      try { rpcClient.destroy(); } catch (e) {}
      rpcClient = null;
      currentToken = "";
    }
  }
};

async function setStatus(logFn) {
  if (!rpcClient || !rpcClient.user) return;
  if (!currentConfig.enabled) {
    try { await rpcClient.user.setPresence({ activities: [] }); } catch(e) {}
    logFn("[RPC] Статус сброшен.");
    return;
  }

  try {
    logFn("[RPC] Установка нового статуса...");
    const activities = [];
    const status = new RichPresence(rpcClient)
      .setApplicationId('367827983903490050')
      .setType(currentConfig.type)
      .setName(currentConfig.name)
      .setDetails(currentConfig.details || undefined)
      .setState(currentConfig.state || undefined)
      .setStartTimestamp(Date.now())
      .setPlatform('desktop');

    if (currentConfig.type === 'STREAMING' && currentConfig.url) {
      status.setURL(currentConfig.url);
    }

    if (currentConfig.image) {
      try {
        const getExtendURL = await RichPresence.getExternal(
          rpcClient,
          '367827983903490050',
          currentConfig.image
        );
        status.setAssetsLargeImage(getExtendURL[0].external_asset_path);
        status.setAssetsLargeText(currentConfig.name);
      } catch (err) {
        logFn(`[RPC] Ошибка загрузки картинки: ${err.message}`);
      }
    }

    activities.push(status);
    if (currentConfig.customText) {
       const custom = new CustomStatus(rpcClient)
         .setEmoji('')
         .setState(currentConfig.customText);
       activities.push(custom);
    }

    await rpcClient.user.setPresence({ activities: activities });
    logFn(`[RPC] Статус [${currentConfig.type}] ${currentConfig.name} установлен!`);
    
  } catch (e) {
    logFn(`[RPC] Ошибка установки: ${e.message}`);
  }
}