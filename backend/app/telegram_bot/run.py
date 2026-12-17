import logging

from telegram import Update

from app.config import settings
from app.telegram_bot.bot import ParentTelegramService, build_application

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("app.telegram_bot.run")


def main() -> None:
    token = (settings.telegram_bot_token or "").strip()
    if not token:
        raise SystemExit(
            "TELEGRAM_BOT_TOKEN is not set. Add it to .env before running python -m app.telegram_bot.run."
        )

    service = ParentTelegramService()
    application = build_application(token=token, service=service)
    logger.info("Starting parent Telegram bot (long polling)...")
    application.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
