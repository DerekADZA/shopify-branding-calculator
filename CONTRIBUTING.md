# Contributing

1. Fork the repo and create a feature branch
2. Make changes in `api/` (backend) or `theme/` (Shopify frontend)
3. Run `npm test` in `api/` to confirm nothing is broken
4. Submit a Pull Request with a clear description of the change

## Tips

- Test theme changes against a Shopify development store
- The API and theme are decoupled — you can work on either independently
- `api/services/branding/priceCache.js` controls cache TTL — adjust for your needs
