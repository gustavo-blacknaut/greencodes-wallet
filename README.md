# GreenCodes Wallet

Carteira autocustodial de criptomoedas para desktop, feita com [Tauri](https://tauri.app). Um projeto GreenCodes Labs.

- **Redes:** Solana, Ethereum, BNB Chain e Polygon
- **Ativos:** SOL, ETH, BNB, POL, e USDT e USDC em todas as redes
- **Tamanho:** cerca de 3 MB instalado
- **Servidores próprios:** nenhum. O app fala direto com RPCs públicos e com a CoinGecko para cotações. As chamadas da Solana passam pelo processo Rust, porque os RPCs oficiais recusam requisições vindas de WebViews.

## Recursos

- Uma única seed BIP39 de 24 palavras para todas as redes. É compatível com Phantom e Solflare (`m/44'/501'/0'/0'`) e com MetaMask (`m/44'/60'/0'/0/0`).
- Recebimento com QR code e envio com revisão, taxa estimada e confirmação por senha.
- Saldo consolidado em BRL ou USD, com variação de 24h e alocação por ativo.
- Lista de favoritos com mais de 25 tokens populares verificados e busca de qualquer token pela CoinGecko ou pelo endereço do contrato.
- Modo de teste na Solana Devnet, com SOL e USDC de teste, para treinar envios sem arriscar dinheiro.
- Backup criptografado em arquivo `.gcwallet`.
- Opção de abrir sem senha no computador atual, rodando em segundo plano na bandeja e iniciando com o Windows.

## Segurança

| Camada | Proteção |
| --- | --- |
| Seed | AES-256-GCM com chave derivada da senha (PBKDF2-SHA256, 600 mil iterações) |
| Arquivo da carteira | Selado com DPAPI do Windows; copiado para outro usuário ou outro PC, não abre |
| Acesso sem senha | Opcional, também selado com DPAPI |
| Captura de tela | A janela com a seed fica excluída de prints, gravações e acesso remoto (`WDA_EXCLUDEFROMCAPTURE`). Pode ser ativado para o app inteiro |
| Clipper | Depois de copiar um endereço, o app confere se outro programa trocou o conteúdo da área de transferência |
| Força bruta | Espera progressiva depois de 5 senhas erradas |
| Envio | Endereço validado por rede, destaque do início e do fim, aviso de primeiro envio |
| WebView | CSP restrita às origens das redes e de cotações; sem DevTools em produção |
| Ransomware | Backup `.gcwallet` para guardar fora do PC; a seed em papel restaura tudo |

Nenhum software protege uma carteira num computador já comprometido por keylogger ou acesso remoto malicioso. Para valores altos, use uma carteira de hardware.

## Desenvolvimento

Requisitos: Node 20+, Rust estável e as [dependências do Tauri](https://tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev
```

Build de produção, com instalador NSIS:

```bash
npm run tauri build
```

## Estrutura

```
src/
  app.js      telas e fluxo
  wallet.js   derivação de chaves, saldos e transações
  catalog.js  tokens populares verificados
  store.js    cofre criptografado, preferências e backup
  ui.js       modais, toasts e utilitários
  icons.js    ícones e logos
  style.css   tema
src-tauri/
  src/lib.rs  DPAPI, armazenamento, proteção de captura e backup
```

## Licença

MIT
