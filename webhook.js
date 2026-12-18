/*!
 * ShadowORBS - Webhook Sender (V1 Full Embed & V2 Support)
 */

async function sendWebhook(webhookUrl, payload) {
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`HTTP ${res.status}: ${err.slice(0, 100)}`);
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function buildLegacyPayload(data) {
  const colorInt = data.v1Color ? parseInt(data.v1Color.replace('#', ''), 16) : 5814783;

  const embed = {
    title: data.v1Title || undefined,
    description: data.v1Desc || undefined,
    color: colorInt,
    author: data.v1AuthorName ? {
      name: data.v1AuthorName,
      icon_url: data.v1AuthorIcon || undefined
    } : undefined,
    thumbnail: data.v1Thumbnail ? { url: data.v1Thumbnail } : undefined,
    image: data.v1Image ? { url: data.v1Image } : undefined,
    footer: data.v1Footer ? {
      text: data.v1Footer,
      icon_url: data.v1FooterIcon || undefined
    } : undefined,
    fields: []
  };

  if (data.v1Fields) {
    const lines = data.v1Fields.split('\n');
    lines.forEach(line => {
      const [name, value] = line.split('|');
      if (name && value) {
        embed.fields.push({ name: name.trim(), value: value.trim(), inline: false });
      }
    });
  }

  // Удаляем пустые свойства, чтобы Discord не ругался
  if (embed.fields.length === 0) delete embed.fields;
  if (!embed.author) delete embed.author;
  if (!embed.footer) delete embed.footer;

  // Проверка: если в эмбеде вообще ничего нет, не отправляем его
  const hasEmbedContent = embed.title || embed.description || embed.image || embed.thumbnail || embed.fields || embed.author || embed.footer;
  
  const finalPayload = {
    username: data.v1Username || "ShadowORBS",
    avatar_url: data.v1AvatarUrl || undefined,
  };

  if (hasEmbedContent) {
    finalPayload.embeds = [embed];
  }

  // Если вообще ничего не введено (ни контента, ни эмбеда)
  if (!finalPayload.embeds && !data.v1Content) {
    throw new Error("Пустое сообщение (заполните хотя бы одно поле)");
  }

  if (data.v1Content) finalPayload.content = data.v1Content;

  return finalPayload;
}

function buildV2Payload(data) {
  const containerComponents = [];

  if (data.v2Gif) {
    containerComponents.push({
      type: 12, // MediaGallery
      items: [{ media: { url: data.v2Gif } }]
    });
    containerComponents.push({ type: 14, divider: true, spacing: 1 });
  }

  if (data.v2Text) {
    containerComponents.push({
      type: 10, // TextDisplay
      content: data.v2Text
    });
    containerComponents.push({ type: 14, divider: true, spacing: 1 });
  }

  if (data.v2Footer) {
    containerComponents.push({
      type: 10,
      content: `### ${data.v2Footer}`
    });
  }

  if (containerComponents.length === 0) {
    throw new Error("Пустой V2 контейнер (заполните хотя бы одно поле)");
  }

  return {
    flags: 32768,
    components: [
      {
        type: 17, // Container
        accent_color: 5814783,
        components: containerComponents
      }
    ]
  };
}

module.exports = {
  async apply(webhookUrl, type, data, logFn) {
    logFn(`[WEBHOOK] Отправка сообщения (Тип: ${type})...`);
    
    let payload;
    try {
      if (type === 'v2') {
        payload = buildV2Payload(data);
      } else {
        payload = buildLegacyPayload(data);
      }
    } catch (e) {
      logFn(`[WEBHOOK] ❌ Ошибка сборки: ${e.message}`);
      return { ok: false, error: e.message };
    }

    const result = await sendWebhook(webhookUrl, payload);
    if (result.ok) {
      logFn("[WEBHOOK] ✅ Сообщение успешно отправлено!");
    } else {
      logFn(`[WEBHOOK] ❌ Ошибка: ${result.error}`);
    }
    return result;
  }
};