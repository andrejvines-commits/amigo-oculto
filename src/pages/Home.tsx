import { FormEvent, useState } from 'react';
import { api } from '../api';

export default function Home() {
  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [suggestedValue, setSuggestedValue] = useState('');
  const [rules, setRules] = useState('');
  const [names, setNames] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const participants = names.split('\n').map((n) => n.trim()).filter(Boolean);
      const r = await api<{ code: string; adminToken: string }>('create_group', {
        name, eventDate, suggestedValue, rules, participants,
      });
      window.location.hash = `#/admin/${r.code}/${r.adminToken}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="titulo">
      <h1 id="titulo">Crie seu grupo de amigo oculto</h1>
      <p>Cadastre os participantes, faça o sorteio uma única vez e cada pessoa consulta seu resultado na tela.</p>
      <form onSubmit={submit} className="card">
        <label>Nome do grupo *
          <input required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Natal da família" />
        </label>
        <div className="row">
          <label>Data da confraternização
            <input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
          </label>
          <label>Valor sugerido
            <input maxLength={40} value={suggestedValue} onChange={(e) => setSuggestedValue(e.target.value)} placeholder="Ex.: R$ 50,00" />
          </label>
        </div>
        <label>Regras
          <textarea maxLength={1000} rows={3} value={rules} onChange={(e) => setRules(e.target.value)} placeholder="Ex.: presente útil, sem compras online…" />
        </label>
        <label>Participantes (um nome por linha)
          <textarea rows={6} value={names} onChange={(e) => setNames(e.target.value)} placeholder={'Ana Souza\nBruno Lima\nCarla Dias'} aria-describedby="dica-nomes" />
        </label>
        <p id="dica-nomes" className="hint">
          Use nomes distintos (com sobrenome se houver repetidos): cada pessoa selecionará o próprio nome na lista. Você poderá adicionar ou remover participantes até iniciar o sorteio.
        </p>
        <p className="alert warn">Depois que o sorteio começar, a lista não poderá ser editada e o sorteio não poderá ser refeito.</p>
        <div role="alert">{error && <p className="alert error">{error}</p>}</div>
        <button type="submit" disabled={busy}>{busy ? 'Criando…' : 'Criar grupo'}</button>
      </form>
    </section>
  );
}
