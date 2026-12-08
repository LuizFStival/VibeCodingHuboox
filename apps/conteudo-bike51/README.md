# Máquina de conteúdo · Equipe Bike51

Gera os carrosséis do Instagram da @equipebike51 a partir de um `post.json`: artes em PNG (1080×1350), molduras com as janelas de foto transparentes para o Canva, PDF editável e legenda.

- **Quem usa:** a equipe Huboox, pelo Codex ou pelo Claude. As instruções para a IA estão em `AGENTS.md`.
- **Modelos de slide:** `MODELOS.md`.
- **Marca:** `marca/`.
- **Post de referência:** `conteudos/2026-12-temporada-em-numeros/` ("A temporada 2026 em números").

## Rodar
```bash
npm install
npx playwright install chromium
npm run render -- conteudos/2026-12-temporada-em-numeros/post.json
```
Sem as fotos em `assets/fotos/`, as artes saem com os espaços marcados "FOTO". Isso é esperado: as fotos dos atletas não vão para o Git porque o repositório é público.
