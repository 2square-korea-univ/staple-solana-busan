use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("Signer is not the vault admin")]
    Unauthorized,
    #[msg("Vault already holds the maximum number of asset slots")]
    TooManyAssets,
    #[msg("Asset is already registered")]
    AssetAlreadyRegistered,
    #[msg("Asset is not registered in this vault")]
    AssetNotRegistered,
    #[msg("The share mint cannot be registered as an asset")]
    ShareMintAsAsset,
    #[msg("Asset decimals exceed the supported maximum")]
    UnsupportedDecimals,
    #[msg("Price must be greater than zero")]
    ZeroPrice,
    #[msg("Weight cap must be between 1 and 10000 bps")]
    InvalidWeightCap,
    #[msg("Price validity window must be greater than zero")]
    InvalidPriceAge,
    #[msg("Deposits are disabled for this asset")]
    DepositsDisabled,
    #[msg("A price used for NAV is older than the validity window")]
    StalePrice,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Deposit value is too small to mint any share")]
    ZeroShares,
    #[msg("First deposit must be worth more than the locked dead shares")]
    FirstDepositTooSmall,
    #[msg("Deposit would exceed the asset deposit cap")]
    DepositCapExceeded,
    #[msg("Deposit would exceed the asset weight cap")]
    WeightCapExceeded,
    #[msg("Shares minted are below the requested minimum")]
    SlippageExceeded,
    #[msg("Redeem would pay out nothing")]
    NothingToRedeem,
    #[msg("Remaining accounts must be [mint, reserve, recipient] for every asset slot in order")]
    InvalidRemainingAccounts,
    #[msg("Account does not match the registered asset slot")]
    SlotAccountMismatch,
    #[msg("min_amounts_out must be empty or have one entry per asset slot")]
    InvalidMinAmounts,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("The faucet PDA must be the mint authority of the asset")]
    FaucetNotMintAuthority,
    #[msg("Signer is not the vault allocator")]
    NotAllocator,
    #[msg("Buffer ratio must be at most 10000 bps")]
    InvalidBuffer,
    #[msg("Rate growth limit must be greater than zero")]
    InvalidRateLimit,
    #[msg("Vault already holds the maximum number of venues")]
    TooManyVenues,
    #[msg("Vault already holds the maximum number of positions")]
    TooManyPositions,
    #[msg("Venue is not registered in this vault")]
    VenueNotRegistered,
    #[msg("Venue kind does not match this instruction or account")]
    VenueKindMismatch,
    #[msg("Position is already registered")]
    PositionAlreadyRegistered,
    #[msg("Position is not registered in this vault")]
    PositionNotRegistered,
    #[msg("Account does not match the registered venue or position")]
    VenueAccountMismatch,
    #[msg("Venue state does not belong to this asset")]
    VenueAssetMismatch,
    #[msg("New allocations to this venue are disabled")]
    VenueDisabled,
    #[msg("Position is marked impaired")]
    PositionImpaired,
    #[msg("Allocation would push the venue over its weight cap")]
    VenueCapExceeded,
    #[msg("Allocation would leave the buffer below its target")]
    BufferBelowTarget,
    #[msg("An exchange rate used for NAV is older than the validity window")]
    StaleRate,
    #[msg("Venue returned less than the booked value")]
    VenueShortPaid,
    #[msg("Venue changed an account it must not touch")]
    VenueTamperedAccount,
    #[msg("Buffer cannot pay this redeem; use redeem_with_venues")]
    InsufficientBuffer,
    #[msg("Buffer and venue legs cannot pay this redeem")]
    InsufficientLiquidity,
    #[msg("Remaining accounts must hold one venue state per position, in order")]
    InvalidVenueStates,
    #[msg("Remaining shareholders' holdings per share would fall")]
    RedeemInvariantBroken,
    #[msg("Price move exceeds the per-update limit for this asset")]
    PriceMoveTooLarge,
    #[msg("Name must be at most 16 bytes")]
    InvalidName,
    #[msg("Assets with a transfer fee cannot be sent to a venue")]
    TransferFeeNotSupported,
    #[msg("Position does not hold that many units")]
    UnitsExceedPosition,
    #[msg("Price move limit must be at most 10000 bps")]
    InvalidPriceGuard,
    #[msg("Venue rate is below the highest rate seen; the admin must recognize the loss")]
    VenueRateFell,
    #[msg("Venue rate is below the given minimum")]
    VenueRateBelowMinimum,
}
