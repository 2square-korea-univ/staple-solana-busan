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
}
