# 02: Address checks and multiple Wallets

**What to build:** a visitor pastes many addresses at once and gets clear feedback on each, while every valid Wallet still loads. See spec 1.1, stories 1–9.

**Blocked by:** 01

**Status:** done

- [x] Addresses separated by commas, spaces or new lines are all accepted
- [x] Duplicates are removed
- [x] An invalid address is shown with its reason, and the valid ones still load
- [x] A Wallet with no balance and no history is kept, with a warning
- [x] A token account address is replaced by its owning Wallet, with a note
- [x] Any other non-Wallet address is rejected with an explanation
- [x] More than 20 Wallets is refused with a clear message
- [x] Each case is covered by an API-level test
