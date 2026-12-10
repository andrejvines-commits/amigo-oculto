# 🎁 Amigo Oculto

Aplicativo em português do Brasil com frontend **React + Vite**. Por padrão, funciona como **modelo local**, sem configuração externa. Para compartilhar grupos entre dispositivos, configure o backend **Supabase**. Não usa SMS nem coleta telefones.

## Modelo local: comece aqui

Requisito: Node.js 20 ou superior. No terminal, nesta pasta:

```powershell
npm install
npm run dev
```

Abra o endereço exibido no terminal (geralmente `http://localhost:5173`). Crie um grupo com nomes fictícios e inicie o sorteio. Na lista de participantes, cada pessoa tem um link individual e um botão para copiá-lo. Abra os links em abas do mesmo navegador para testar: cada link identifica a pessoa e mostra seu resultado ao tocar no botão. O link também pode ser aberto antes do sorteio, mas só mostra o resultado depois que o organizador o iniciar. Os dados permanecem no navegador após atualizar a página, até serem excluídos ou o armazenamento ser limpo.

**Atenção:** os links individuais são apenas para o modelo local: não abrem o grupo em outros navegadores ou celulares e não garantem privacidade. Dados e resultados ficam visíveis no armazenamento do navegador e podem ser alterados por quem usa o dispositivo. Não use dados reais nem prometa sigilo. Uma publicação no GitHub Pages funciona da mesma forma: cada navegador tem seus próprios dados. O modo Supabase atual usa o link geral e seleção de nome; links individuais compartilháveis exigem uma implementação adicional no backend.

## Como funciona

1. O organizador cria o grupo, inclui a lista pré-aprovada de participantes e compartilha o link do grupo.
2. O organizador inicia o sorteio. O backend cria uma distribuição completa uma única vez: ninguém tira a si mesmo e cada participante é sorteado uma vez. Depois disso, não é possível editar a lista nem refazer o sorteio.
3. Após o sorteio, cada pessoa seleciona seu nome na lista e toca em **Ver meu resultado**. O nome fica marcado como consultado e o resultado aparece na tela.
4. A mesma sessão pode repetir a solicitação para recuperar o mesmo resultado. Outra sessão não pode reivindicar um nome já marcado.

### Privacidade e limites deste fluxo

- **Não enviamos SMS e não coletamos telefone.**
- O link público lista os nomes pré-aprovados e informa quais já foram marcados; não divulga resultados.
- No modo Supabase, o organizador pode ver quem já consultou, mas a interface não mostra resultados individuais. No modelo local, quem usa o dispositivo pode acessar todos os resultados pelo armazenamento do navegador.
- No link geral, a sessão usa um token aleatório guardado no `sessionStorage` do navegador. No link individual local, o próprio link identifica a sessão. A consulta é válida por 7 dias.
- **Sem verificação por telefone ou conta, não é possível confirmar a identidade de quem escolhe um nome.** Qualquer pessoa com o link pode reivindicar um nome ainda disponível e ver o resultado correspondente. Compartilhe o link apenas com o grupo. Se alguém escolher o nome de outra pessoa, fale com o organizador; o nome já marcado não pode ser liberado pelo app.
- Coletamos apenas os nomes pré-aprovados, os dados do grupo e o estado de consulta, necessários para fazer o sorteio e controlar a consulta única. Ao fim do evento, o organizador pode excluir o grupo para apagar esses dados.

## Segurança do backend Supabase

- O navegador recebe apenas a URL do projeto e a chave **anon/publishable** pública; a `service_role` fica somente nos secrets do Supabase.
- RLS está ligado e sem políticas para `anon`/`authenticated`; o acesso ao banco passa pela Edge Function.
- O sorteio é persistido atomicamente no backend. Restrições SQL impedem autoatribuição, repetição de destinatário e sorteio repetido.
- A reivindicação do nome é atômica no banco, com sessão armazenada como hash. Há limite de 30 tentativas por IP por hora na reivindicação.
- Nomes públicos e estados de consulta não incluem os resultados. Os resultados só são retornados à sessão que reivindicou aquele nome.

## Estrutura

```
src/                         Frontend React
supabase/migrations/         Esquema, RLS, triggers e funções atômicas
supabase/functions/_shared/  Lógica de sorteio e serviço
supabase/functions/amigo-oculto/  Edge Function e acesso ao banco
tests/                       Testes
.github/workflows/deploy.yml Deploy no GitHub Pages
```

## Configurar o modo Supabase

Requisitos: Node 20+ e [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npm install
npm test
```

Para usar o Supabase em vez do modelo local, copie `.env.example` para `.env`, defina `VITE_APP_MODE=supabase` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` com a URL e a chave pública do projeto. Reinicie o servidor:

```bash
npm run dev
```

Para executar também o backend Supabase localmente, rode `supabase start`. Em um projeto local de teste recém-criado, aplique as migrations com `supabase db reset` (esse comando apaga os dados do banco local) e inicie a função:

```bash
supabase functions serve amigo-oculto
```

Use `VITE_SUPABASE_URL=http://127.0.0.1:54321` e a anon key local indicada por `supabase status`.

## Configurar o Supabase

1. Crie um projeto no [Supabase](https://supabase.com).
2. Vincule o projeto e aplique as migrations:
   ```bash
   supabase login
   supabase link --project-ref SEU_PROJECT_REF
   supabase db push
   ```
3. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são injetadas no ambiente das Edge Functions pelo Supabase. Se quiser restringir CORS, configure o secret `ALLOWED_ORIGIN` para a origem do site, por exemplo `https://SEU-USUARIO.github.io`:
   ```bash
   supabase secrets set ALLOWED_ORIGIN=https://SEU-USUARIO.github.io
   ```
4. Publique a função:
   ```bash
   supabase functions deploy amigo-oculto --no-verify-jwt
   ```
5. Em *Project Settings → API*, copie **Project URL** e a chave **anon/publishable** para a configuração do frontend. **Nunca** use a `service_role` no frontend.

## Publicar no GitHub Pages

1. Envie este código para um repositório GitHub (não inclua `.env`).
2. No repositório, abra *Settings → Pages → Build and deployment → Source: GitHub Actions*.
3. Sem configuração adicional, a publicação usa o modelo local. Para usar Supabase, em *Settings → Secrets and variables → Actions → Variables*, cadastre:
   - `VITE_APP_MODE` com o valor `supabase`
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Faça push para `main`. O workflow `.github/workflows/deploy.yml` roda os testes, compila com `VITE_BASE=/<nome-do-repo>/` e publica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.
5. Se configurou CORS, `ALLOWED_ORIGIN` deve ser `https://SEU-USUARIO.github.io` (sem o caminho do repositório).

O roteamento usa hash (`#/…`), sem configuração especial de fallback. Para um domínio próprio na raiz, use `VITE_BASE=/`.

## Testes

`npm test` cobre a distribuição sem autoatribuição, sorteio único, edição bloqueada após o sorteio, consulta marcada apenas uma vez, repetição idempotente da mesma sessão, tentativas concorrentes e sigilo dos resultados.

## Custos e limites

- **GitHub Pages**: gratuito para repositórios públicos, sujeito a limites de banda e tamanho publicados pelo GitHub. Consulte a documentação atual do GitHub Pages.
- **Supabase Free**: tem cotas de banco, Edge Functions e tráfego; projetos gratuitos podem ser pausados após períodos de inatividade. Consulte os limites e a política atuais no painel/documentação do Supabase.
- Este fluxo não usa provedor pago de SMS. O domínio próprio, se escolhido, pode ter custos de registro.
