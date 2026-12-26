# Datalogger Solar · UFPel (GitHub Pages)

Dashboard web estático, responsivo e **somente leitura** para visualizar os dados de radiação PAR (`ZTS300`), temperatura/umidade do ar (`SHT45`) e temperatura dos painéis solares (`DS18B20`) obtidos exclusivamente a partir da planilha **Google Sheets**.

## Recursos

- **Visão Geral:** KPIs (PAR atual, Pico PAR, DLI médio diário, ΔT máx. Painel − Ar), cards individuais dos 11 sensores e curva PAR do período.
- **Gráficos Interativos:** Canvas nativo sem dependências externas, zoom por arrasto horizontal, duplo clique para restaurar, tooltip com crosshair, clique na legenda para ocultar/mostrar séries e lacunas reais em leituras ausentes.
- **Resumo Diário:** gráficos de barras (DLI, Pico PAR e Térmico Diário) + tabela responsiva ordenável. Quando não há aba `Resumo_Diario`, o cálculo é feito automaticamente usando o intervalo real entre amostras (ignorando lacunas > 1h).
- **Dados & Exportação:** filtro por período, busca por data/hora, filtro de leituras com falha/ausência, paginação, ordenação e download CSV (`;` Excel BR ou `,`) com proteção contra formula injection.
- **Fonte de Dados (exclusivamente Google Sheets, sem upload):**
  - Conexão ao vivo somente leitura via Google Apps Script (`apps_script/apps_script_public_api.gs`) ou URL pública CSV do Google Sheets.
  - Nenhum upload ou envio de arquivos para o site.
  - Dados de demonstração (5 dias simulados) enquanto nenhuma planilha real estiver configurada.
- **Tema Claro/Escuro:** segue o sistema por padrão, com alternância rápida no cabeçalho e controle explícito de 3 estados (`Sistema`, `Claro`, `Escuro`) na aba **Fonte de Dados**.

## Segurança (Leia antes de publicar)

> **Nunca** coloque neste repositório público:
> - A URL de produção usada pela Orange Pi (`google_apps_script.gs`, que aceita `doPost` e expõe `Config`/`Reles`);
> - `SPREADSHEET_ID`, `.env`, `config.salt`, `datalogger.sqlite` ou chaves SSH.

Use sempre o endpoint separado e **somente leitura** em `apps_script/apps_script_public_api.gs`.

## Como publicar a API somente leitura no Google Sheets

1. Abra sua planilha no Google Sheets → **Extensões → Apps Script**.
2. Crie um **novo projeto** ou um novo arquivo de script separado (para não alterar o Web App da Orange Pi) e cole o conteúdo de `apps_script/apps_script_public_api.gs`.
3. Preencha `SPREADSHEET_ID` **apenas lá no editor do Google** com o ID da planilha.
4. Clique em **Implantar → Nova implantação → App da Web**:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
5. Copie a URL `https://script.google.com/macros/s/.../exec` gerada:
   - Teste colando na aba **Fonte de Dados** do site; ou
   - Para deixar automático para todos os visitantes, cole em `DEFAULT_APPS_SCRIPT_URL` dentro de [js/config.js](js/config.js).

*Alternativa sem Apps Script:* publique a aba de dados como CSV em **Arquivo → Compartilhar → Publicar na Web → CSV** e cole a URL em `DEFAULT_CSV_URL` ou na aba **Fonte de Dados**.

## Como testar localmente

```powershell
cd datalogger-solar-web
python -m http.server 8080
```

Abra `http://localhost:8080` no navegador. *(É necessário servidor HTTP local porque os scripts usam ES Modules `type="module"`.)*

## Como publicar no GitHub Pages

1. Crie um repositório público novo no GitHub (ex.: `datalogger-solar-web`).
2. Dentro **somente** da pasta `datalogger-solar-web/` (nunca na pasta pai com o backup!):

```powershell
cd datalogger-solar-web
git init -b main
git add .
git commit -m "feat: dashboard web estatico do datalogger solar"
git remote add origin https://github.com/Alan-junior/datalogger-solar-web.git
git push -u origin main
```

3. No GitHub, acesse **Settings → Pages → Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: `main` / `/ (root)`
4. Em poucos minutos o site estará disponível em:
   `https://alan-junior.github.io/datalogger-solar-web/`
