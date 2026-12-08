import { Bot, InlineKeyboard, type Context } from "grammy";
import type { FastifyBaseLogger } from "fastify";
import { isDbConnectionError, withDbRetry } from "../db/errors.js";
import { prisma } from "../db/prisma.js";
import { redeemActivationCode, setGuardianLanguage } from "../services/activationService.js";
import { answerQuestion, answerQuestionForStudent } from "../services/answerService.js";
import type { QuestionCategory } from "../services/classifier.js";
import {
  resolveActorByChatId,
  type ResolvedGuardian,
} from "../services/authorizationService.js";
import {
  CONSENT_CATEGORIES,
  getConsentState,
  hasConsent,
  recordConsent,
} from "../services/consentService.js";
import type { NotificationChannel } from "../notifications/channel.js";
import { TelegramChannel } from "../notifications/telegramChannel.js";
import type { Language } from "../generated/prisma/enums.js";
import { safeErrorForLog } from "./errors.js";
import { isLanguageChangeRequest } from "./languageIntent.js";
import { messages } from "./messages.js";

export interface CreateBotOptions {
  token: string;
  logger: FastifyBaseLogger;
}

type PendingInput =
  | { kind: "escalation_reply"; escalationId: string; studentName: string };

interface BotDeps {
  logger: FastifyBaseLogger;
  channel: NotificationChannel;
  /** Pending text input per chat. One bot process, so an in-memory map is enough. */
  pending: Map<string, PendingInput>;
}

function chatIdOf(ctx: Context): string | null {
  const id = ctx.chat?.id ?? ctx.from?.id;
  return id === undefined ? null : String(id);
}

/**
 * Guardians always use their saved language instead of this helper.
 */
function preferredLanguage(ctx: Context, fallback: Language = "en"): Language {
  return ctx.from?.language_code?.toLowerCase().startsWith("te") ? "te" : fallback;
}

const PARENT_COMMANDS = [
  { command: "start", description: "Link your account or choose your language" },
  { command: "help", description: "What I can help you with" },
  { command: "language", description: "Change language (English / Telugu)" },
  { command: "privacy", description: "How your data is used" },
  { command: "consent", description: "Review or give your permission" },
  { command: "withdraw", description: "Withdraw your permission" },
] as const;

function languageKeyboard(): InlineKeyboard {
  return new InlineKeyboard().text("English", "lang:en").text("తెలుగు", "lang:te");
}

type ConsentSourceTag = "activation" | "command";

function consentKeyboard(source: ConsentSourceTag): InlineKeyboard {
  return new InlineKeyboard()
    .text("I agree", `consent:grant:${source}`)
    .text("Not now", `consent:decline:${source}`);
}

/** Shared guard for the parent-only consent commands. */
async function resolveGuardian(
  ctx: Context,
): Promise<{ kind: "guardian"; guardianId: string; instituteId: string; language: Language } | null> {
  const chatId = chatIdOf(ctx);
  if (!chatId) return null;

  const actor = await resolveActorByChatId(chatId);
  if (!actor) {
    await ctx.reply(messages.needCode());
    return null;
  }
  if (actor.kind === "teacher") {
    // Teachers should use the dashboard, not Telegram
    await ctx.reply("Teachers should use the web dashboard. Please log in at the dashboard URL.");
    return null;
  }
  return actor;
}

async function answerCallback(ctx: Context): Promise<void> {
  try {
    await ctx.answerCallbackQuery();
  } catch {
    // Expired callback queries are harmless.
  }
}

/**
 * Runs a handler. Connection-class database failures are retried once after a
 * short pause (safe because every write is idempotent). If it still fails, the
 * user gets a friendly "system is busy" message; any other failure gets the
 * generic fallback. Secrets and SQL text never reach the user or the log.
 */
async function safely(
  ctx: Context,
  logger: FastifyBaseLogger,
  run: () => Promise<void>,
): Promise<void> {
  try {
    await withDbRetry(run, { retries: 1, delayMs: 750 });
  } catch (error) {
    logger.error(`Telegram handler failed: ${safeErrorForLog(error)}`);
    const fallback = isDbConnectionError(error)
      ? messages.databaseBusy()
      : messages.genericError();
    try {
      await ctx.reply(fallback);
    } catch {
      // The user may have blocked the bot; nothing else to do.
    }
  }
}

/**
 * Sets the default parent menu.
 * Errors are logged and ignored: a missing menu must never stop the bot.
 */
export async function syncCommandMenu(bot: Bot, logger: FastifyBaseLogger): Promise<void> {
  try {
    await bot.api.setMyCommands([...PARENT_COMMANDS]);
  } catch (error) {
    logger.warn(`Could not set the default command menu: ${safeErrorForLog(error)}`);
  }
}

async function handleStart(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const raw = typeof ctx.match === "string" ? ctx.match.trim() : "";
    const code = raw.split(/\s+/)[0] ?? "";

    // A linked parent who sends /start again wants the language options, not a
    // new activation code.
    const actor = await resolveActorByChatId(chatId);

    if (!code) {
      if (actor?.kind === "guardian") {
        await ctx.reply(messages.languagePrompt(actor.name), {
          reply_markup: languageKeyboard(),
        });
        return;
      }
      await ctx.reply(messages.needCode());
      return;
    }

    if (actor) {
      await ctx.reply(messages.alreadyLinked());
      return;
    }

    const result = await redeemActivationCode({ code, chatId });

    if (!result.ok) {
      const message =
        result.reason === "already_linked" || result.reason === "target_already_linked"
          ? messages.alreadyLinked()
          : messages.linkFailed();
      await ctx.reply(message);
      return;
    }

    if (result.role === "guardian") {
      deps.logger.info("Guardian linked through an activation code");
      await ctx.reply(messages.languagePrompt(result.name), {
        reply_markup: languageKeyboard(),
      });
      return;
    }

    // Teacher linking - inform them to use dashboard
    deps.logger.info("Teacher attempted to link via Telegram");
    await ctx.reply(
      "Teacher accounts are managed via the web dashboard. Please contact your institute admin for dashboard access."
    );
  });
}

async function handleLanguageChoice(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const choice = Array.isArray(ctx.match) ? ctx.match[1] : undefined;
    if (choice !== "en" && choice !== "te") return;
    const language: Language = choice;

    await answerCallback(ctx);

    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const result = await setGuardianLanguage(chatId, language);
    if (!result.ok) {
      await ctx.reply(messages.languageNotAvailable());
      return;
    }

    await ctx.reply(messages.welcome(result.name, result.language));

    // Consent is asked at activation, after the language is known. Nothing is
    // recorded as granted until the parent taps the button.
    const linked = await resolveActorByChatId(chatId);
    if (linked?.kind === "guardian") {
      const granted = await hasConsent(linked.instituteId, linked.guardianId, "data_processing");
      if (!granted) {
        await ctx.reply(messages.consentNotice(result.language), {
          reply_markup: consentKeyboard("activation"),
        });
      }
    }
  });
}

async function handleLanguageCommand(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const actor = await resolveActorByChatId(chatId);
    if (!actor) {
      await ctx.reply(messages.unknownChat());
      return;
    }
    if (actor.kind === "teacher") {
      await ctx.reply("Teachers should use the web dashboard.");
      return;
    }

    await ctx.reply(messages.languagePrompt(actor.name), {
      reply_markup: languageKeyboard(),
    });
  });
}

async function handleHelp(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const actor = await resolveActorByChatId(chatId);
    if (!actor) {
      await ctx.reply(messages.needCode());
      return;
    }

    if (actor.kind === "guardian") {
      await ctx.reply(messages.parentHelp(actor.language));
      return;
    }

    await ctx.reply("Teachers should use the web dashboard for announcements, escalations, and CSV uploads.");
  });
}

async function handlePrivacyCommand(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const guardian = await resolveGuardian(ctx);
    if (!guardian) return;

    const state = await getConsentState(guardian.instituteId, guardian.guardianId);
    await ctx.reply(messages.privacyNotice(state, guardian.language));
  });
}

async function handleConsentCommand(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const guardian = await resolveGuardian(ctx);
    if (!guardian) return;

    const state = await getConsentState(guardian.instituteId, guardian.guardianId);
    const text = messages.consentStatus(state, guardian.language);

    if (Object.values(state).every((value) => value === "granted")) {
      await ctx.reply(text);
      return;
    }
    await ctx.reply(text, { reply_markup: consentKeyboard("command") });
  });
}

async function handleWithdrawCommand(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const guardian = await resolveGuardian(ctx);
    if (!guardian) return;

    await recordConsent({
      instituteId: guardian.instituteId,
      guardianId: guardian.guardianId,
      status: "withdrawn",
      source: "telegram_command",
    });
    await ctx.reply(messages.consentWithdrawn(guardian.language));
  });
}

async function handleConsentChoice(
  ctx: Context,
  deps: BotDeps,
  action: "grant" | "decline",
  source: ConsentSourceTag,
): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    await answerCallback(ctx);

    const guardian = await resolveGuardian(ctx);
    if (!guardian) return;

    // Every tap appends a row. The latest row per category is the state, so a
    // guardian can change their mind in either direction any number of times.
    await recordConsent({
      instituteId: guardian.instituteId,
      guardianId: guardian.guardianId,
      status: action === "grant" ? "granted" : "withdrawn",
      source: source === "activation" ? "telegram_activation" : "telegram_command",
      categories: CONSENT_CATEGORIES,
    });

    await ctx.reply(
      action === "grant"
        ? messages.consentGranted(guardian.language)
        : messages.consentDeclined(guardian.language),
    );
  });
}

async function handleOtherMessage(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const chatId = chatIdOf(ctx);
    if (!chatId) {
      await ctx.reply(messages.unknownChat());
      return;
    }

    const actor = await resolveActorByChatId(chatId);
    if (!actor) {
      await ctx.reply(messages.unknownChat());
      return;
    }

    const question = ctx.message?.text ?? "";

    if (actor.kind === "teacher") {
      await ctx.reply("Teachers should use the web dashboard for all teacher functions.");
      return;
    }

    // Photos, stickers and other non-text updates never reach the AI or a
    // teacher, and never create an empty escalation.
    if (!question.trim()) {
      await ctx.reply(messages.textOnly(actor.language));
      return;
    }

    // "change language to English", "భాష మార్చండి", ... show the picker instead
    // of being classified as a school question.
    if (isLanguageChangeRequest(question)) {
      await ctx.reply(messages.languagePrompt(actor.name), {
        reply_markup: languageKeyboard(),
      });
      return;
    }

    const result = await answerQuestion(chatId, question);

    if (result.kind === "escalated" && result.escalationId) {
      // Escalation is created - teacher will see it in dashboard
      // We don't notify via Telegram anymore; dashboard handles it
      deps.logger.info(`Question escalated to dashboard: ${result.escalationId}`);
    }

    if (result.kind === "consent_required") {
      await ctx.reply(result.text, { reply_markup: consentKeyboard("command") });
      return;
    }

    if (result.kind === "choose_child" && result.options?.length) {
      const keyboard = new InlineKeyboard();
      for (const option of result.options) {
        // The callback only carries ids; the answer service re-checks access.
        keyboard.text(option.name, `ask:${result.category}:${option.studentId}`).row();
      }
      await ctx.reply(result.text, { reply_markup: keyboard });
      return;
    }

    await ctx.reply(result.text);
  });
}

const ASK_PATTERN = /^ask:(attendance|marks|progress|fees|announcements):([A-Za-z0-9_-]+)$/;
const CONSENT_PATTERN = /^consent:(grant|decline):(activation|command)$/;

async function handleChildChoice(ctx: Context, deps: BotDeps): Promise<void> {
  await safely(ctx, deps.logger, async () => {
    const match = Array.isArray(ctx.match) ? ctx.match : [];
    const category = match[1] as Exclude<QuestionCategory, "other"> | undefined;
    const studentId = match[2];
    if (!category || !studentId) return;

    await answerCallback(ctx);

    const chatId = chatIdOf(ctx);
    if (!chatId) return;

    const result = await answerQuestionForStudent(chatId, studentId, category);
    if (result.kind === "consent_required") {
      await ctx.reply(result.text, { reply_markup: consentKeyboard("command") });
      return;
    }
    await ctx.reply(result.text);
  });
}

/**
 * Builds the grammY bot (long polling). All business logic lives in the
 * services, so this function is only wiring: it is never called by tests.
 */
export function createBot({ token, logger }: CreateBotOptions): Bot {
  const bot = new Bot(token);

  const deps: BotDeps = {
    logger,
    channel: new TelegramChannel(bot.api),
    pending: new Map<string, PendingInput>(),
  };

  // Any unhandled update error is logged (redacted) and swallowed: a bad
  // update must not crash the process. The user still gets a friendly reply.
  bot.catch(async (error) => {
    logger.error(`Unhandled Telegram update error: ${safeErrorForLog(error.error)}`);
    try {
      await error.ctx.reply(
        isDbConnectionError(error.error) ? messages.databaseBusy() : messages.genericError(),
      );
    } catch {
      // The chat may be gone; the error is already logged safely.
    }
  });

  bot.command("start", (ctx) => handleStart(ctx, deps));
  bot.command("help", (ctx) => handleHelp(ctx, deps));
  bot.command("language", (ctx) => handleLanguageCommand(ctx, deps));
  bot.command("lang", (ctx) => handleLanguageCommand(ctx, deps));
  bot.command("privacy", (ctx) => handlePrivacyCommand(ctx, deps));
  bot.command("consent", (ctx) => handleConsentCommand(ctx, deps));
  bot.command("withdraw", (ctx) => handleWithdrawCommand(ctx, deps));
  bot.callbackQuery(/^lang:(en|te)$/, (ctx) => handleLanguageChoice(ctx, deps));
  bot.callbackQuery(CONSENT_PATTERN, (ctx) => {
    const match = Array.isArray(ctx.match) ? ctx.match : [];
    const action = match[1] === "grant" ? "grant" : "decline";
    const source = match[2] === "activation" ? "activation" : "command";
    return handleConsentChoice(ctx, deps, action, source);
  });
  bot.callbackQuery(ASK_PATTERN, (ctx) => handleChildChoice(ctx, deps));
  bot.on("message", (ctx) => handleOtherMessage(ctx, deps));

  return bot;
}