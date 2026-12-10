/**
 * Switches for features that are built but not shown yet.
 * Deposits: top up, pay from deposit, balances. Paused on purpose; set to true to show them again.
 */
export const DEPOSITS_ENABLED = false;

/**
 * The old notes are imported in two passes. Until pass 2 (subsidies, photographer, chip-ins,
 * transfers, money leaving the club) is in, the balance is shown as not final.
 */
export const HISTORY_MONEY_COMPLETE = true;
