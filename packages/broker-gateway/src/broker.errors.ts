import { AppError } from '@app/core';
import { ERROR_CODES } from '@app/shared';

/** The broker rejected the login/password/server (provider code E_AUTH). */
export class BrokerAuthError extends AppError {
  constructor() {
    super('The broker rejected the login. Check the account number, password and server.', 400, {
      code: ERROR_CODES.BROKER_AUTH_FAILED,
    });
  }
}

/** Unknown server name; `suggestions` are close matches from the provider. */
export class BrokerServerNotFoundError extends AppError {
  constructor(readonly suggestions: string[]) {
    super('We could not find that broker server. Check the server name.', 400, {
      code: ERROR_CODES.BROKER_SERVER_NOT_FOUND,
      details: { suggestions },
    });
  }
}

/** The account exists but cannot serve requests yet (not deployed or still connecting). */
export class BrokerNotReadyError extends AppError {
  constructor(message = 'The broker connection is not ready yet. Please try again shortly.') {
    super(message, 409, { code: ERROR_CODES.BROKER_NOT_READY });
  }
}

export class BrokerSymbolNotFoundError extends AppError {
  constructor(symbol: string) {
    super(`The broker does not offer ${symbol}`, 404, {
      code: ERROR_CODES.BROKER_SYMBOL_NOT_FOUND,
    });
  }
}

/** The terminal refused the order (MT retcode other than placed/done). */
export class BrokerTradeRejectedError extends AppError {
  constructor(
    readonly retcode: number,
    readonly retcodeName: string,
    brokerMessage: string,
  ) {
    super(`The broker rejected the order: ${brokerMessage}`, 422, {
      code: ERROR_CODES.BROKER_TRADE_REJECTED,
      details: { retcode, retcodeName },
    });
  }
}
