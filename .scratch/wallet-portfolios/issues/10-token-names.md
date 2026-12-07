# 10: Token names

**What to build:** tokens show their symbol and name (for example "USDC") instead of a shortened mint address. Names and USD prices come from one Jupiter token lookup per refresh, which replaces the separate price lookup. Added after testing ticket 03, where USDC showed as `EPjF…Dt1v`.

**Blocked by:** 03

**Status:** ready-for-agent

- [ ] Tokens Jupiter knows show their symbol, with the name on hover; unknown tokens still show the shortened mint
- [ ] One lookup per refresh supplies both names and prices (in batches of up to 100 mints)
- [ ] Jupiter's current address (`api.jup.ag`) is used; an optional `JUPITER_API_KEY` raises the rate limit
- [ ] An API-level test covers known and unknown token names
- [ ] A test covers the Jupiter lookup: batching, the response mapping and the optional key
