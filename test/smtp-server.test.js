import 'dotenv/config';
import { test, after, before } from 'node:test';
import assert from 'node:assert';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { startSmtpServer, stopSmtpServer } from '../src/smtp-server.js';
import { emailStorage } from '../src/email-storage.js';

const PORT = process.env.SMTP_PORT || 2525;

before(() => {
  startSmtpServer();
});

after((done) => {
  stopSmtpServer(done);
});

test('SMTP server should receive and store emails', async () => {
  await emailStorage.clear();

  const transporter = nodemailer.createTransport({
    host: 'localhost',
    port: PORT,
    secure: false,
    auth: {
      user: 'testuser',
      pass: 'testpass'
    },
    tls: {
      rejectUnauthorized: false
    }
  });

  const mailOptions = {
    from: 'sender@example.com',
    to: 'receiver@example.com',
    subject: 'Test SMTP',
    text: 'Hello world',
    html: '<b>Hello world</b>'
  };

  await transporter.sendMail(mailOptions);

  // Wait a bit for async parsing
  await new Promise(resolve => setTimeout(resolve, 500));

  const emails = await emailStorage.list();
  assert.strictEqual(emails.length, 1);
  assert.strictEqual(emails[0].from, 'sender@example.com');
  assert.deepStrictEqual(emails[0].to, ['receiver@example.com']);
  assert.strictEqual(emails[0].subject, 'Test SMTP');
  assert.strictEqual(emails[0].text, 'Hello world');
  assert.strictEqual(emails[0].html, '<b>Hello world</b>');

  const receiverMailbox = await emailStorage.list('receiver@example.com');
  const otherMailbox = await emailStorage.list('other@example.com');
  assert.strictEqual(receiverMailbox.length, 1);
  assert.strictEqual(otherMailbox.length, 0);
});

test('SMTP server should survive a connection reset during a transaction', async () => {
  await emailStorage.clear();

  // smtp-server only reports resets that happen after MAIL FROM
  const commands = ['EHLO test\r\n', 'MAIL FROM:<sender@example.com>\r\n'];
  await new Promise((resolve, reject) => {
    const socket = net.connect(PORT, '127.0.0.1');
    let response = '';
    socket.on('error', reject);
    socket.on('close', resolve);
    socket.on('data', (chunk) => {
      response += chunk;
      if (!/^\d{3} .*\r\n$/m.test(response)) return;
      response = '';
      if (commands.length > 0) {
        socket.write(commands.shift());
      } else {
        socket.resetAndDestroy();
      }
    });
  });
  await new Promise(resolve => setTimeout(resolve, 200));

  const transporter = nodemailer.createTransport({
    host: 'localhost',
    port: PORT,
    secure: false,
    tls: {
      rejectUnauthorized: false
    }
  });
  await transporter.sendMail({
    from: 'sender@example.com',
    to: 'receiver@example.com',
    subject: 'After reset',
    text: 'Still alive'
  });

  const emails = await emailStorage.list();
  assert.strictEqual(emails.length, 1);
  assert.strictEqual(emails[0].subject, 'After reset');
});
