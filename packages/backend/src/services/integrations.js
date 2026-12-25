const crypto = require('crypto');
const { db } = require('../config/db');

async function emitWebhook(event, payload) {
  const targets = db.data.webhooks.filter(
    (w) => w.is_active && (!w.events || w.events.includes(event))
  );

  if (process.env.WEBHOOK_TARGET_URL) {
    targets.push({
      target_url: process.env.WEBHOOK_TARGET_URL,
      secret: process.env.WEBHOOK_SIGNING_SECRET || 'shaheen_webhook_secret',
    });
  }

  const body = JSON.stringify({
    event,
    timestamp: new Date().toISOString(),
    data: payload,
  });

  await Promise.allSettled(
    targets.map(async (target) => {
      const signature = crypto
        .createHmac('sha256', target.secret || '')
        .update(body)
        .digest('hex');

      await fetch(target.target_url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shaheen-Event': event,
          'X-Shaheen-Signature': signature,
        },
        body,
      });
    })
  );
}

function sendPushNotification({ userId, title, body, data }) {
  // Abstraction ready for FCM / OneSignal / WhatsApp via wakeel-saas
  return {
    queued: true,
    channel: process.env.FCM_SERVER_KEY ? 'fcm' : 'stub',
    userId,
    title,
    body,
    data,
  };
}

module.exports = { emitWebhook, sendPushNotification };
