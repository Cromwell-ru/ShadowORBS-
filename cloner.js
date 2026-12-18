/*!
 * ShadowORBS - Server Cloner Module (Clean & Selective)
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(token, method, url, body) {
  const headers = { "Authorization": token };
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(`https://discord.com/api/v9${url}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (res.status === 204) return {};
  return await res.json();
}

module.exports = {
  async clone(sourceId, targetId, token, options, logFn) {
    try {
      logFn("[CLONER] Начинаю клонирование...");
      logFn(`[CLONER] Источник: ${sourceId} -> Цель: ${targetId}`);

      const sourceGuild = await api(token, "GET", `/guilds/${sourceId}?with_counts=true`);
      const sourceChannels = await api(token, "GET", `/guilds/${sourceId}/channels`);
      const sourceRoles = await api(token, "GET", `/guilds/${sourceId}/roles`);
      const sourceEmojis = await api(token, "GET", `/guilds/${sourceId}/emojis`);

      logFn("[CLONER] Очищаю целевой сервер от старых каналов...");
      const targetChannels = await api(token, "GET", `/guilds/${targetId}/channels`);
      let deleted = 0;
      for (const ch of targetChannels) {
        try {
          await api(token, "DELETE", `/channels/${ch.id}`);
          deleted++;
          await sleep(300);
        } catch (e) {
          logFn(`[CLONER] Не удалось удалить канал ${ch.name}: ${e.message}`);
        }
      }
      logFn(`[CLONER] Очистка завершена. Удалено каналов: ${deleted}`);
      await sleep(1000);

      if (options.name || options.icon) {
        logFn("[CLONER] Обновляю название/иконку...");
        try {
          const payload = {};
          if (options.name) payload.name = sourceGuild.name;
          
          if (options.icon && sourceGuild.icon) {
            const iconUrl = `https://cdn.discordapp.com/icons/${sourceId}/${sourceGuild.icon}.png?size=256`;
            const imgRes = await fetch(iconUrl);
            const buf = await imgRes.arrayBuffer();
            payload.icon = "data:image/png;base64," + Buffer.from(buf).toString("base64");
          }

          await api(token, "PATCH", `/guilds/${targetId}`, payload);
        } catch (e) {
          logFn(`[CLONER] Ошибка обновления названия: ${e.message}`);
        }
      }

      if (options.roles) {
        logFn(`[CLONER] Клонирую роли (${sourceRoles.length})...`);
        const sortedRoles = [...sourceRoles].sort((a, b) => a.position - b.position);
        
        for (const role of sortedRoles) {
          if (role.name === "@everyone") continue;
          try {
            await api(token, "POST", `/guilds/${targetId}/roles`, {
              name: role.name, color: role.color, hoist: role.hoist,
              mentionable: role.mentionable, permissions: role.permissions
            });
            logFn(`[CLONER] Создана роль: ${role.name}`);
            await sleep(500);
          } catch (e) {
            logFn(`[CLONER] Ошибка создания роли ${role.name}: ${e.message}`);
          }
        }
      }

      const channelMap = {}; 
      if (options.categories) {
        logFn("[CLONER] Клонирую категории...");
        const categories = sourceChannels.filter(c => c.type === 4);
        
        for (const cat of categories) {
          try {
            const newCat = await api(token, "POST", `/guilds/${targetId}/channels`, {
              name: cat.name, type: 4, position: cat.position
            });
            channelMap[cat.id] = newCat.id;
            logFn(`[CLONER] Создана категория: ${cat.name}`);
            await sleep(500);
          } catch (e) {
            logFn(`[CLONER] Ошибка создания категории ${cat.name}: ${e.message}`);
          }
        }
      }

      if (options.channels) {
        logFn("[CLONER] Клонирую каналы...");
        const normalChannels = sourceChannels.filter(c => c.type !== 4);
        
        for (const ch of normalChannels) {
          try {
            const parentId = ch.parent_id ? channelMap[ch.parent_id] : undefined;
            const payload = {
              name: ch.name, type: ch.type, topic: ch.topic || undefined,
              nsfw: ch.nsfw || false, bitrate: ch.bitrate || undefined,
              user_limit: ch.user_limit || undefined, position: ch.position,
              parent_id: parentId
            };
            await api(token, "POST", `/guilds/${targetId}/channels`, payload);
            logFn(`[CLONER] Создан канал: #${ch.name}`);
            await sleep(500);
          } catch (e) {
            logFn(`[CLONER] Ошибка создания канала ${ch.name}: ${e.message}`);
          }
        }
      }

      if (options.emojis && sourceEmojis.length > 0) {
        logFn(`[CLONER] Клонирую эмодзи (${sourceEmojis.length})...`);
        for (const emoji of sourceEmojis) {
          try {
            const ext = emoji.animated ? "gif" : "png";
            const emojiUrl = `https://cdn.discordapp.com/emojis/${emoji.id}.${ext}?size=48`;
            const imgRes = await fetch(emojiUrl);
            const buf = await imgRes.arrayBuffer();
            const data = "data:image/" + ext + ";base64," + Buffer.from(buf).toString("base64");

            await api(token, "POST", `/guilds/${targetId}/emojis`, {
              name: emoji.name, image: data
            });
            logFn(`[CLONER] Скопировано эмодзи: ${emoji.name}`);
            await sleep(800);
          } catch (e) {
            logFn(`[CLONER] Ошибка копирования эмодзи ${emoji.name}: ${e.message}`);
          }
        }
      }

      logFn("[CLONER] ✅ Клонирование успешно завершено!");
      return { ok: true };

    } catch (e) {
      logFn(`[CLONER] ❌ Критическая ошибка: ${e.message}`);
      return { ok: false, error: e.message };
    }
  }
};