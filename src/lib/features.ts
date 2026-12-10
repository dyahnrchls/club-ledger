/**
 * Switches for features that are built but not shown yet.
 * Deposits: top up, pay from deposit, balances, corrections. Set to false to hide them again.
 */
export const DEPOSITS_ENABLED = true;

/**
 * The old notes are imported in two passes. Until pass 2 (subsidies, photographer, chip-ins,
 * transfers, money leaving the club) is in, the balance is shown as not final.
 */
export const HISTORY_MONEY_COMPLETE = true;
