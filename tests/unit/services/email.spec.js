// tests/unit/services/email.spec.js
// Unit tests for email service — Nodemailer primary, SendGrid fallback
"use strict";

const { ServiceBroker } = require("moleculer");

// ── Mock nodemailer ──────────────────────────────────────────
const mockSendMail = jest.fn();
const mockVerify = jest.fn().mockResolvedValue(true); // default: connection OK
const mockClose = jest.fn();

jest.mock("nodemailer", () => ({
  createTransport: jest.fn(() => ({
    sendMail: mockSendMail,
    verify: mockVerify,
    close: mockClose,
  })),
}));

// ── Bootstrap ────────────────────────────────────────────────
let broker, emailService;

const createBroker = async (env = {}) => {
  const originalEnv = { ...process.env };

  // Clear SMTP/SendGrid vars to avoid cross-test contamination
  delete process.env.SMTP_HOST;
  delete process.env.USER_MAIL;
  delete process.env.USER_PASSWORD;
  delete process.env.SENDGRID_API_KEY;
  delete process.env.FROM_EMAIL;
  delete process.env.SMTP_PORT;
  delete process.env.SMTP_SECURE;

  Object.assign(process.env, env);

  broker = new ServiceBroker({ logger: false });

  // Stub template.model service
  broker.createService({
    name: "template.model",
    actions: {
      findOne: { handler: () => null },
    },
  });

  // Clear both Node and Jest module caches so env changes take effect
  jest.resetModules();
  delete require.cache[require.resolve("../../../services/email.service")];

  emailService = broker.createService(require("../../../services/email.service"));
  await broker.start();

  // Restore env properly (process.env can't be reassigned)
  for (const key of Object.keys(env)) {
    if (originalEnv[key] !== undefined) {
      process.env[key] = originalEnv[key];
    } else {
      delete process.env[key];
    }
  }
  return { broker, emailService };
};

afterEach(async () => {
  if (broker) await broker.stop();
  jest.clearAllMocks();
  // Re-set default for mockVerify since clearAllMocks resets it
  mockVerify.mockResolvedValue(true);
});

// ═════════════════════════════════════════════════════════════
// PROVIDER SELECTION
// ═════════════════════════════════════════════════════════════

describe("email provider selection", () => {
  test("selects SMTP as primary when USER_MAIL is set", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });
    expect(emailService.settings.provider).toBe("smtp");
  });

  test("selects SMTP as primary when SMTP_HOST is set", async () => {
    await createBroker({ SMTP_HOST: "smtp.custom.com" });
    expect(emailService.settings.provider).toBe("smtp");
  });

  test("sets fallbackProvider to sendgrid when SENDGRID_API_KEY exists", async () => {
    await createBroker({
      USER_MAIL: "test@example.com",
      USER_PASSWORD: "pass",
      SENDGRID_API_KEY: "SG.test-key",
    });
    expect(emailService.settings.provider).toBe("smtp");
    expect(emailService.settings.fallbackProvider).toBe("sendgrid");
  });

  test("sets fallbackProvider to null when no SENDGRID_API_KEY", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });
    expect(emailService.settings.fallbackProvider).toBeNull();
  });
});

// ═════════════════════════════════════════════════════════════
// SMTP PRIMARY — SEND
// ═════════════════════════════════════════════════════════════

describe("email.send (SMTP primary)", () => {
  test("sends via SMTP on first attempt", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    mockSendMail.mockResolvedValueOnce({
      messageId: "msg-1",
      accepted: ["recipient@example.com"],
    });

    const result = await broker.call("email.send", {
      to: "recipient@example.com",
      subject: "Test",
      html: "<p>Hello</p>",
    });

    expect(result.success).toBe(true);
    expect(result.provider).toBe("smtp");
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  test("retries on SMTP failure then succeeds on second attempt", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    emailService.sleep = jest.fn().mockResolvedValue();

    mockSendMail
      .mockRejectedValueOnce(new Error("Connection refused"))
      .mockResolvedValueOnce({
        messageId: "msg-2",
        accepted: ["recipient@example.com"],
      });

    const result = await broker.call("email.send", {
      to: "recipient@example.com",
      subject: "Test",
      html: "<p>Hello</p>",
    });

    expect(result.success).toBe(true);
    expect(result.attempt).toBe(2);
    expect(result.provider).toBe("smtp");
    expect(mockSendMail).toHaveBeenCalledTimes(2);
  });

  test("fails after all retries when no fallback configured", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    emailService.sleep = jest.fn().mockResolvedValue();

    mockSendMail.mockRejectedValue(new Error("SMTP permanently down"));

    await expect(
      broker.call("email.send", {
        to: "recipient@example.com",
        subject: "Test",
        html: "<p>Hello</p>",
      })
    ).rejects.toThrow(/no fallback configured/i);

    expect(mockSendMail).toHaveBeenCalledTimes(3);
  });
});

// ═════════════════════════════════════════════════════════════
// RATE LIMITING
// ═════════════════════════════════════════════════════════════

describe("email rate limiting", () => {
  test("rejects when rate limit exceeded", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    emailService.emailCounter = 100;
    emailService.emailCounterResetTime = Date.now() + 60 * 60 * 1000;

    await expect(
      broker.call("email.send", {
        to: "recipient@example.com",
        subject: "Test",
        html: "<p>Hello</p>",
      })
    ).rejects.toThrow(/rate limit/i);
  });

  test("resets counter after expiry window", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    emailService.emailCounter = 100;
    emailService.emailCounterResetTime = Date.now() - 1000;

    mockSendMail.mockResolvedValueOnce({
      messageId: "msg-3",
      accepted: ["recipient@example.com"],
    });

    const result = await broker.call("email.send", {
      to: "recipient@example.com",
      subject: "Test",
      html: "<p>Hello</p>",
    });

    expect(result.success).toBe(true);
    expect(emailService.emailCounter).toBe(1);
  });
});

// ═════════════════════════════════════════════════════════════
// STATS
// ═════════════════════════════════════════════════════════════

describe("email.getStats", () => {
  test("returns correct stats with provider info", async () => {
    await createBroker({ USER_MAIL: "test@example.com", USER_PASSWORD: "pass" });

    const result = await broker.call("email.getStats");

    expect(result.success).toBe(true);
    expect(result.stats.provider).toBe("smtp");
    expect(result.stats.limit).toBe(100);
    expect(result.stats.emailsSentThisHour).toBe(0);
  });
});
