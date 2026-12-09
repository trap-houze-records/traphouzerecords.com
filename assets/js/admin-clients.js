window.ClientAdminModule = (() => {
  const escapeHtml = (value = '') => String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
  // Campos type="number" aceitam ponto decimal; a vírgula portuguesa torna o valor inválido e vazio.
  const numericAmount = cents => (Number(cents || 0) / 100).toFixed(2);
  const formatSeconds = value => {
    const seconds = Math.max(0, Math.floor(Number(value || 0)));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  const paymentMeta = item => {
    const amount = Number(item.amountCents || 0) / 100;
    const paid = item.paidCents === undefined ? (item.paymentStatus === 'paid' ? amount : 0) : Number(item.paidCents || 0) / 100;
    const due = Math.max(0, amount - paid);
    const deferred = item.category !== 'recording' && ['master', 'mix-master'].includes(item.requestedService) && !Number(item.masterFinalized) && due > 0;
    return { amount, paid, due, deferred, label: item.clientPlanId && amount === 0 ? 'Incluído no plano mensal' : deferred ? paid > 0 ? `Parcial · restante após conclusão da Master (${due.toFixed(2)} €)` : `A pagar após conclusão da Master · ${due.toFixed(2)} €` : due === 0 ? 'Pago' : paid > 0 ? `Parcial · faltam ${due.toFixed(2)} €` : `Em falta · ${due.toFixed(2)} €` };
  };

  function mount(root, options) {
    const apiBase = options.apiBase;
    const getToken = options.getToken;
    const getCsrf = options.getCsrf;
    let clients = [];
    let portal;
    const revealedPasswords = new Map();
    const adminAudioUrls = new Map();
    const openAdminComments = new Set();
    const mixServices = options.mixMasterServices || [];

    function generatePassword() {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
    }
    async function copyPassword(value) {
      if (!value) throw new Error('Gere ou introduza uma palavra-passe primeiro.');
      await navigator.clipboard.writeText(value);
      options.onNotice?.('Palavra-passe copiada. Guarde-a ou envie-a ao cliente agora.', 'success');
    }

    async function api(path, request = {}) {
      const response = await fetch(`${apiBase}${path}`, {
        ...request,
        headers: {
          ...(request.body ? { 'Content-Type': 'application/json' } : {}),
          Authorization: `Bearer ${getToken()}`,
          ...(request.method && request.method !== 'GET' ? { 'X-CMS-CSRF': getCsrf() } : {}),
          ...request.headers
        }
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Não foi possível concluir o pedido.');
      return result;
    }

    function recordForm(type, item) {
      const track = type === 'tracks';
      const recording = track && item.category === 'recording';
      const label = track ? 'Nome' : 'Serviço';
      const name = track ? 'title' : 'service';
      const payment = paymentMeta(item);
      const recordingOptions = track ? portal.tracks.filter(candidate => candidate.category === 'recording' && candidate.id !== item.id).map(candidate => `<option value="${escapeHtml(candidate.id)}" ${candidate.id === item.sourceTrackId ? 'selected' : ''}>${escapeHtml(candidate.title)}</option>`).join('') : '';
      const versions = track ? (item.versions || []) : [];
      const comments = track ? (item.comments || []) : [];
      const versionLabels = new Map(versions.map(version => [version.id, version.label]));
      const versionRows = versions.map(version => `<div class="manager-track-version"><div><b>${escapeHtml(version.label)}</b><small>${escapeHtml(version.originalName)}</small></div><div><button type="button" data-admin-version-play="${escapeHtml(version.id)}" data-version-label="${escapeHtml(version.label)}" data-track-id="${escapeHtml(item.id)}">Ouvir</button><button type="button" class="danger" data-admin-version-delete="${escapeHtml(version.id)}" data-track-id="${escapeHtml(item.id)}">Apagar</button></div></div>`).join('');
      const recordingFileRows = versions.map(version => `<div class="manager-track-version"><div><b>${escapeHtml(version.originalName)}</b></div><div><button type="button" data-admin-version-play="${escapeHtml(version.id)}" data-version-label="Gravação" data-track-id="${escapeHtml(item.id)}">Ouvir</button><button type="button" class="danger" data-admin-version-delete="${escapeHtml(version.id)}" data-track-id="${escapeHtml(item.id)}">Apagar</button></div></div>`).join('');
      const automaticFirstLabel = item.requestedService === 'master' ? 'Mix' : 'Gravação';
      const needsMasterFinalization = ['master', 'mix-master'].includes(item.requestedService);
      const commentRows = comments.map(comment => {
        const versionId = comment.versionId || versions[0]?.id || '';
        return `<article class="manager-track-comment" data-admin-comment-row="${escapeHtml(comment.id)}"><button type="button" data-admin-comment-seek="${Number(comment.positionSeconds || 0)}" data-version-id="${escapeHtml(versionId)}" data-track-id="${escapeHtml(item.id)}">${escapeHtml(versionLabels.get(versionId) || 'Versão')} · ${formatSeconds(comment.positionSeconds)}</button><div><b>${comment.authorType === 'admin' ? 'Trap Houze' : 'Artista'}</b><p data-admin-comment-body>${escapeHtml(comment.body)}</p><div class="manager-track-comment-actions" data-admin-comment-actions><button type="button" data-admin-comment-edit-open="${escapeHtml(comment.id)}">Editar</button><button type="button" class="danger" data-admin-comment-delete="${escapeHtml(comment.id)}" data-track-id="${escapeHtml(item.id)}">Apagar</button></div><form data-admin-comment-edit="${escapeHtml(comment.id)}" data-track-id="${escapeHtml(item.id)}" hidden><textarea name="body" rows="2" maxlength="2000" required>${escapeHtml(comment.body)}</textarea><div><button type="submit">Guardar</button><button type="button" data-admin-comment-edit-cancel>Cancelar</button></div></form></div></article>`;
      }).join('');
      const versionOptions = versions.map(version => `<option value="${escapeHtml(version.id)}">${escapeHtml(version.label)} · ${escapeHtml(version.originalName)}</option>`).join('');
      const commentsOpen = openAdminComments.has(item.id);
      const trackConfiguration = track && !recording ? `<div class="manager-record-grid"><label class="admin-field"><span>Área</span><select data-field="category"><option value="mix-master" selected>Mix & Master</option><option value="recording">Gravações</option></select></label><label class="admin-field"><span>Fase</span><select data-field="stage">${[['start', 'Gravação'], ['mix', 'Mix'], ['master', 'Master']].map(([value, text]) => `<option value="${value}" ${item.stage === value ? 'selected' : ''}>${text}</option>`).join('')}</select></label></div><div class="manager-record-grid"><label class="admin-field"><span>Serviço pedido</span><select data-field="requestedService"><option value="">Sem pedido</option>${mixServices.map(service => `<option value="${escapeHtml(service.id)}" ${item.requestedService === service.id ? 'selected' : ''}>${escapeHtml(service.title)}</option>`).join('')}</select></label><label class="admin-field"><span>Gravação de origem</span><select data-field="sourceTrackId"><option value="">Nenhuma</option>${recordingOptions}</select></label></div><label class="admin-check" data-master-finalization-control><input type="checkbox" data-field="masterFinalized" ${Number(item.masterFinalized) ? 'checked' : ''} ${needsMasterFinalization ? '' : 'disabled'}><span>Master finalizada — incluir saldo em falta como dívida</span></label><small class="admin-hint" data-master-finalization-hint ${needsMasterFinalization ? 'hidden' : ''}>Escolhe um serviço com Master para ativar esta opção.</small>` : track ? '' : `<label class="admin-field"><span>Data e hora</span><input type="datetime-local" data-field="startsAt" value="${escapeHtml((item.startsAt || '').replace(' ', 'T').slice(0, 16))}"></label>`;
      const billingFields = recording ? '' : `<div class="manager-record-grid"><label class="admin-field"><span>Valor (€)</span><input type="number" step="0.01" min="0" data-field="amount" value="${numericAmount(item.amountCents)}"></label><label class="admin-field"><span>Recebido (€)</span><input type="number" step="0.01" min="0" data-field="paidAmount" value="${payment.paid.toFixed(2)}"></label></div><label class="admin-field"><span>Link de pagamento</span><input type="url" data-field="paymentUrl" value="${escapeHtml(item.paymentUrl || '')}" placeholder="https://"></label>`;
      const recordingWorkspace = `<div class="manager-track-workspace"><strong>Ficheiro da gravação</strong><div class="manager-track-version-list">${recordingFileRows || '<small>Nenhum ficheiro carregado.</small>'}</div>${versions.length ? `<audio controls preload="none" data-admin-track-audio="${escapeHtml(item.id)}"></audio><small data-admin-track-time>Escolhe o ficheiro para ouvir.</small>` : ''}<form data-admin-track-upload="${escapeHtml(item.id)}"><input name="file" type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/mp4,audio/aac,audio/ogg" required><input name="label" type="hidden" value="Gravação"><button type="submit">Enviar ficheiro</button></form></div>`;
      const mixWorkspace = `<div class="manager-track-workspace"><strong>Versões no Trap Houze Player (${versions.length})</strong><div class="manager-track-version-list">${versionRows || '<small>Sem versões carregadas.</small>'}</div>${versions.length ? `<audio controls preload="none" data-admin-track-audio="${escapeHtml(item.id)}"></audio><small data-admin-track-time>Escolhe uma versão para ouvir.</small>` : ''}<form data-admin-track-upload="${escapeHtml(item.id)}"><input name="file" type="file" accept="audio/mpeg,audio/wav,audio/x-wav,audio/flac,audio/mp4,audio/aac,audio/ogg" required>${versions.length ? '<input name="label" maxlength="120" placeholder="Nome da versão">' : `<input name="label" type="hidden" value="${automaticFirstLabel}"><small>Primeira versão: ${automaticFirstLabel}</small>`}<button type="submit">Enviar versão</button></form></div><div class="manager-track-workspace manager-track-comments"><button type="button" class="manager-comments-toggle" data-toggle-admin-comments="${escapeHtml(item.id)}" aria-expanded="${commentsOpen ? 'true' : 'false'}"><strong>Comentários</strong><span>${comments.length}</span></button><div data-admin-comments-panel ${commentsOpen ? '' : 'hidden'}>${commentRows || '<small>Sem comentários.</small>'}${versions.length ? `<form data-admin-track-comment="${escapeHtml(item.id)}"><select name="versionId" required>${versionOptions}</select><input name="body" maxlength="2000" placeholder="Comentar o ponto atual" required><button type="submit">Comentar</button><small>O comentário fica associado à versão escolhida e ao tempo atual do player.</small></form>` : '<small>Adiciona uma versão antes de comentar.</small>'}</div></div>`;
      return `<article class="manager-record" data-item="${type}" data-id="${item.id}" ${recording ? 'data-track-category="recording"' : ''}>
        <div class="manager-record-top"><strong>${track ? (recording ? 'Gravação' : 'Mix & Master') : 'Reserva'}</strong><button type="button" data-delete="${type}" data-id="${item.id}" aria-label="Remover">×</button></div>
        <label class="admin-field"><span>${label}</span><input data-field="${name}" value="${escapeHtml(item[name])}"></label>
        ${trackConfiguration}
        ${billingFields}
        ${track ? (recording ? recordingWorkspace : mixWorkspace) : ''}
       ${recording ? '' : `<p class="admin-hint">${payment.label}</p>`}
       <button type="button" class="manager-copy" data-save-record>Guardar ${track ? (recording ? 'gravação' : 'música') : 'reserva'}</button>
      </article>`;
    }
    function appointmentForm(item) {
      const payment = paymentMeta(item);
      return `<article class="manager-record" data-appointment="${item.id}">
        <div class="manager-record-top"><strong>Marcação na agenda</strong><button type="button" data-delete-appointment="${item.id}" aria-label="Apagar marcação">×</button></div>
        <label class="admin-field"><span>Serviço</span><input data-appointment-field="service" value="${escapeHtml(item.service)}"></label>
        <div class="manager-record-grid"><label class="admin-field"><span>Início</span><input type="datetime-local" data-appointment-field="startsAt" value="${escapeHtml((item.startsAt || '').replace(' ', 'T').slice(0, 16))}"></label><label class="admin-field"><span>Fim</span><input type="datetime-local" data-appointment-field="endsAt" value="${escapeHtml((item.endsAt || '').replace(' ', 'T').slice(0, 16))}"></label></div>
        <div class="manager-record-grid"><label class="admin-field"><span>Valor (€)</span><input type="number" step="0.01" min="0" data-appointment-field="amount" value="${numericAmount(item.amountCents)}"></label><label class="admin-field"><span>Recebido (€)</span><input type="number" step="0.01" min="0" data-appointment-field="paidAmount" value="${payment.paid.toFixed(2)}"></label></div><p class="admin-hint">${payment.label}</p>
        <label class="admin-field"><span>Link de pagamento</span><input type="url" data-appointment-field="paymentUrl" value="${escapeHtml(item.paymentUrl || '')}" placeholder="https://"></label>
        <label class="admin-field"><span>Estado da sessão</span><select data-appointment-field="status"><option value="pending" ${item.status === 'pending' ? 'selected' : ''}>Pendente</option><option value="confirmed" ${item.status === 'confirmed' ? 'selected' : ''}>Confirmada</option><option value="cancelled" ${item.status === 'cancelled' ? 'selected' : ''}>Cancelada</option></select></label>
        <label class="admin-field"><span>Notas</span><textarea rows="3" data-appointment-field="notes">${escapeHtml(item.notes || '')}</textarea></label>
        <button type="button" class="manager-copy" data-save-appointment>Guardar marcação</button>
      </article>`;
    }

    function planDateLabel(value) {
      if (!value) return '—';
      return new Intl.DateTimeFormat('pt-PT', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${String(value).slice(0, 7)}-15T12:00:00Z`));
    }
    function monthlyPlanCard() {
      const plan = portal.plan;
      if (!plan) {
        const now = new Date();
        const startsOn = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
        return `<article class="client-card client-plan-admin"><div class="manager-title-row"><div><h3>Plano mensal</h3><p class="admin-hint">Atribui horas de aluguer e Mix & Master com saldo acumulável.</p></div><span class="client-plan-admin-state">Sem plano ativo</span></div><form data-plan-create><div class="manager-record-grid"><label class="admin-field"><span>Início do plano</span><input name="startsOn" type="date" value="${startsOn}" required></label><label class="admin-field"><span>Mensalidade (€)</span><input name="monthlyFee" type="number" step="0.01" min="0" value="230" required></label></div><div class="manager-record-grid"><label class="admin-field"><span>Horas de aluguer por ciclo</span><input name="monthlyRentalHours" type="number" step="0.5" min="0" value="20" required></label><label class="admin-field"><span>Mix & Master por ciclo</span><input name="monthlyMixCredits" type="number" step="1" min="0" value="1" required></label></div><button class="manager-copy" type="submit">Ativar plano</button></form></article>`;
      }
      const cycleRows = (plan.cycles || []).slice(0, 12).map(cycle => {
        const due = Math.max(0, Number(cycle.amountCents || 0) - Number(cycle.paidCents || 0));
        const paid = Number(cycle.paidCents || 0) >= Number(cycle.amountCents || 0);
        return `<article class="client-plan-cycle"><div class="client-plan-cycle-heading"><strong>${escapeHtml(planDateLabel(cycle.cycleStart))}</strong><span class="${paid ? 'paid' : 'pending'}">${paid ? 'Pago' : Number(cycle.paidCents || 0) ? `Parcial · faltam ${numericAmount(due)} €` : `Por receber · ${numericAmount(due)} €`}</span><small>Vence a ${escapeHtml(cycle.dueOn)}</small></div><form data-plan-cycle="${escapeHtml(cycle.id)}"><div class="manager-record-grid"><label class="admin-field"><span>Valor (€)</span><input name="amount" type="number" step="0.01" min="0" value="${numericAmount(cycle.amountCents)}" required></label><label class="admin-field"><span>Recebido (€)</span><input name="paidAmount" type="number" step="0.01" min="0" value="${numericAmount(cycle.paidCents)}" required></label></div><label class="admin-field"><span>Link de pagamento</span><input name="paymentUrl" type="url" value="${escapeHtml(cycle.paymentUrl || '')}" placeholder="https://"></label><button class="manager-preview" type="submit">Guardar pagamento</button></form></article>`;
      }).join('');
      const adjustmentRows = (plan.adjustments || []).slice(0, 6).map(item => `<div><span>${escapeHtml(item.reason)}<small>${escapeHtml(String(item.createdAt || '').slice(0, 16))} · ${escapeHtml(item.actor)}</small></span><strong>${Number(item.minutesDelta) > 0 ? '+' : ''}${(Number(item.minutesDelta || 0) / 60).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h</strong></div>`).join('');
      const planActive = plan.status === 'active';
      const stateLabel = !planActive ? 'Terminado' : plan.suspended ? 'Suspenso' : 'Ativo';
      const statusOptions = `<option value="active" ${planActive ? 'selected' : ''}>Ativo</option><option value="cancelled" ${!planActive ? 'selected' : ''}>Terminado</option>`;
      const adjustmentForm = planActive ? `<form class="client-plan-adjust" data-plan-adjustment><strong>Ajustar saldo de horas</strong><p class="admin-hint">Usa valores positivos para adicionar e negativos para retirar horas.</p><div class="manager-record-grid"><label class="admin-field"><span>Ajuste (h)</span><input name="hoursDelta" type="number" step="0.5" placeholder="Ex.: 2 ou -1.5" required></label><label class="admin-field"><span>Motivo</span><input name="reason" maxlength="300" required></label></div><button class="manager-preview" type="submit">Registar ajuste</button></form>` : '';
      return `<article class="client-card client-plan-admin"><div class="manager-title-row"><div><h3>Plano mensal</h3><p class="admin-hint">${planActive ? `Ativo desde ${escapeHtml(plan.startsOn)}${plan.suspended ? ' · suspenso por atraso superior a uma semana' : ''}` : `Terminado · iniciado em ${escapeHtml(plan.startsOn)}`}</p></div><span class="client-plan-admin-state ${plan.suspended || !planActive ? 'suspended' : ''}">${stateLabel}</span></div><div class="client-plan-admin-balances"><div><span>Horas disponíveis</span><strong>${((planActive ? Number(plan.balanceMinutes || 0) : 0) / 60).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h</strong><small>${(Number(plan.usedMinutes || 0) / 60).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h utilizadas · ${(Number(plan.adjustedMinutes || 0) / 60).toLocaleString('pt-PT', { maximumFractionDigits: 1 })}h ajustadas manualmente</small></div><div><span>Mix & Master</span><strong>${planActive ? Number(plan.mixCredits || 0) : 0}</strong><small>${Number(plan.usedMixCredits || 0)} utilizados</small></div></div><form data-plan-settings><input type="hidden" name="startsOn" value="${escapeHtml(plan.startsOn)}"><div class="manager-record-grid"><label class="admin-field"><span>Mensalidade (€)</span><input name="monthlyFee" type="number" step="0.01" min="0" value="${numericAmount(plan.monthlyFeeCents)}" required></label><label class="admin-field"><span>Horas por ciclo</span><input name="monthlyRentalHours" type="number" step="0.5" min="0" value="${(Number(plan.monthlyRentalMinutes || 0) / 60).toFixed(1)}" required></label></div><div class="manager-record-grid"><label class="admin-field"><span>Mix & Master por ciclo</span><input name="monthlyMixCredits" type="number" step="1" min="0" value="${Number(plan.monthlyMixCredits || 0)}" required></label><label class="admin-field"><span>Estado do plano</span><select name="status">${statusOptions}</select></label></div><button class="manager-copy" type="submit">Guardar definições</button></form>${adjustmentForm}<section class="client-plan-adjustments"><strong>Ajustes recentes</strong>${adjustmentRows || '<small>Sem ajustes manuais.</small>'}</section><section class="client-plan-cycle-list"><div class="manager-title-row"><h4>Ciclos e pagamentos</h4><span>Total em falta: ${numericAmount(plan.totalOutstandingCents)} €</span></div>${cycleRows || '<p class="admin-hint">Ainda não existem ciclos do plano.</p>'}</section></article>`;
    }

    function render() {
      adminAudioUrls.forEach(url => URL.revokeObjectURL(url));
      adminAudioUrls.clear();
      if (!portal) {
        root.innerHTML = `<section class="admin-empty"><p class="eyebrow">Clientes</p><h2>Ainda não existem clientes.</h2><p>Cria a primeira conta para começar a gerir músicas, reservas e pagamentos.</p><button class="btn" type="button" data-new-client>+ Novo cliente</button></section>`;
        return;
      }
      const client = portal.client;
      const revealedPassword = revealedPasswords.get(client.id) || '';
      root.innerHTML = `<div class="manager-layout"><aside class="manager-sidebar"><button class="manager-add" type="button" data-new-client>+ Novo cliente</button><div class="manager-client-list">${clients.map(item => `<button type="button" class="${item.id === client.id ? 'active' : ''}" data-client="${item.id}"><strong>${escapeHtml(item.name)}</strong><span>${item.active ? 'Ativo' : 'Pausado'}</span></button>`).join('')}</div></aside>
      <section class="manager-content"><div class="manager-content-heading"><div><p class="eyebrow">Cliente selecionado</p><h2>${escapeHtml(client.name)}</h2></div></div><div class="manager-grid">
        <article class="client-card"><h3>Acesso</h3><label class="admin-field"><span>Nome</span><input data-client-field="name" value="${escapeHtml(client.name)}"></label><label class="admin-field"><span>E-mail</span><input type="email" data-client-field="email" value="${escapeHtml(client.email || '')}"></label><label class="admin-field"><span>WhatsApp</span><input data-client-field="phone" value="${escapeHtml(client.phone || '')}"></label><label class="admin-field"><span>Palavra-passe</span><div class="manager-password"><input type="${revealedPassword ? 'text' : 'password'}" data-client-field="password" value="${escapeHtml(revealedPassword)}" placeholder="Manter a atual" autocomplete="new-password"><button type="button" data-toggle-password>${revealedPassword ? 'Ocultar' : 'Mostrar'}</button></div></label><div class="manager-credential-actions"><button class="manager-copy" type="button" data-generate-password>Gerar nova palavra-passe</button><button class="manager-preview" type="button" data-copy-password ${revealedPassword ? '' : 'disabled'}>Copiar palavra-passe</button></div><p class="manager-security-note">Por segurança, palavras-passe existentes não podem ser recuperadas. Uma nova fica visível aqui depois de a gerar ou guardar.</p><label class="admin-check"><input type="checkbox" data-client-field="active" ${client.active ? 'checked' : ''}><span>Conta com acesso ativo</span></label><button class="manager-copy" type="button" data-save-client>Guardar acesso</button><button class="manager-delete" type="button" data-delete-client>Apagar cliente</button></article>
        <article class="client-card"><div class="manager-title-row"><h3>Mix & Master</h3><button class="client-link" type="button" data-client-add="tracks" data-track-category="mix-master">+ Música</button></div><div class="manager-records">${portal.tracks.filter(item => item.category !== 'recording').map(item => recordForm('tracks', item)).join('') || '<p class="admin-hint">Sem músicas em Mix & Master.</p>'}</div></article>
        ${monthlyPlanCard()}
        <article class="client-card"><div class="manager-title-row"><h3>Gravações</h3><button class="client-link" type="button" data-client-add="tracks" data-track-category="recording">+ Gravação</button></div><div class="manager-records">${portal.tracks.filter(item => item.category === 'recording').map(item => recordForm('tracks', item)).join('') || '<p class="admin-hint">Sem gravações registadas.</p>'}</div></article>
        <article class="client-card"><div class="manager-title-row"><h3>Marcações na agenda</h3></div><div class="manager-records">${portal.appointments.map(appointmentForm).join('') || '<p class="admin-hint">Sem marcações registadas.</p>'}</div></article>
        <article class="client-card"><div class="manager-title-row"><h3>Reservas sem agenda</h3><button class="client-link" type="button" data-client-add="bookings">Adicionar</button></div><div class="manager-records">${portal.bookings.filter(item => !item.appointmentId).map(item => recordForm('bookings', item)).join('') || '<p class="admin-hint">Sem reservas adicionais.</p>'}</div></article>
      </div></section></div>`;
    }

    async function playAdminVersion(trackId, versionId, seekSeconds = 0) {
      const card = root.querySelector(`[data-item="tracks"][data-id="${trackId}"]`);
      const audio = card?.querySelector('[data-admin-track-audio]');
      if (!audio) return;
      const response = await fetch(`${apiBase}/client/admin/tracks/${encodeURIComponent(trackId)}/versions/${encodeURIComponent(versionId)}/file`, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Não foi possível carregar esta versão.');
      }
      const previousUrl = adminAudioUrls.get(trackId);
      if (previousUrl) URL.revokeObjectURL(previousUrl);
      const objectUrl = URL.createObjectURL(await response.blob());
      adminAudioUrls.set(trackId, objectUrl);
      const versionButton = card.querySelector(`[data-admin-version-play="${versionId}"]`);
      const label = versionButton?.dataset.versionLabel || 'Versão';
      const commentVersion = card.querySelector('[data-admin-track-comment] select[name="versionId"]');
      if (commentVersion) commentVersion.value = versionId;
      audio.dataset.versionId = versionId;
      audio.src = objectUrl;
      audio.ontimeupdate = () => {
        const status = card.querySelector('[data-admin-track-time]');
        if (status) status.textContent = `${label} · ${formatSeconds(audio.currentTime)}`;
      };
      await new Promise(resolve => audio.addEventListener('loadedmetadata', resolve, { once: true }));
      audio.currentTime = Math.min(Math.max(0, Number(seekSeconds || 0)), Number.isFinite(audio.duration) ? audio.duration : Number(seekSeconds || 0));
      await audio.play();
    }

    async function refresh(clientId) {
      clients = (await api('/client/admin/clients')).clients;
      const id = clientId || portal?.client?.id || clients[0]?.id;
      portal = id ? await api(`/client/admin/clients/${id}`) : null;
      render();
    }

    function payload(card) {
      const type = card.dataset.item;
      const track = type === 'tracks';
      const field = name => card.querySelector(`[data-field="${name}"]`);
      if (track && card.dataset.trackCategory === 'recording') return { title: field('title').value.trim(), stage: 'start', category: 'recording', requestedService: '', sourceTrackId: '', amount: 0, paidAmount: 0, paymentUrl: '', samplyUrl: '' };
      const base = { amount: Number(field('amount').value || 0), paidAmount: Number(field('paidAmount').value || 0), paymentUrl: field('paymentUrl').value.trim() };
      return type === 'tracks' ? { ...base, title: field('title').value.trim(), stage: field('stage').value, category: field('category').value, requestedService: field('requestedService').value, sourceTrackId: field('sourceTrackId').value, masterFinalized: field('masterFinalized')?.checked || false, samplyUrl: '' } : { ...base, service: field('service').value.trim(), startsAt: field('startsAt').value.replace('T', ' ') };
    }
    function appointmentPayload(card) {
      const field = name => card.querySelector(`[data-appointment-field="${name}"]`);
      return { clientId: portal.client.id, service: field('service').value.trim(), startsAt: field('startsAt').value, endsAt: field('endsAt').value, amount: Number(field('amount').value || 0), paidAmount: Number(field('paidAmount').value || 0), paymentUrl: field('paymentUrl').value.trim(), status: field('status').value, notes: field('notes').value.trim() };
    }

    root.addEventListener('click', event => {
      const selected = event.target.closest('[data-client]');
      if (selected) return refresh(selected.dataset.client).catch(options.onError);
      if (event.target.closest('[data-new-client]')) {
        const password = generatePassword();
        return api('/client/admin/clients', { method: 'POST', body: JSON.stringify({ name: 'Novo cliente', username: `cliente-${Date.now()}`, password }) }).then(result => {
          const clientId = result.id;
          if (!clientId) throw new Error('A conta foi criada, mas não foi possível selecioná-la. Atualize a página e defina uma nova palavra-passe.');
          revealedPasswords.set(clientId, password);
          options.onNotice?.('Cliente criado. Copie agora a palavra-passe apresentada e guarde-a antes de sair desta página.', 'success');
          return refresh(clientId);
        }).catch(options.onError);
      }
      if (event.target.closest('[data-generate-password]')) {
        const input = root.querySelector('[data-client-field="password"]');
        const password = generatePassword();
        input.value = password;
        input.type = 'text';
        revealedPasswords.set(portal.client.id, password);
        const copy = root.querySelector('[data-copy-password]'); if (copy) copy.disabled = false;
        const toggle = root.querySelector('[data-toggle-password]'); if (toggle) toggle.textContent = 'Ocultar';
        options.onNotice?.('Nova palavra-passe gerada. Carregue em Guardar acesso para a aplicar.', 'success');
        return;
      }
      if (event.target.closest('[data-toggle-password]')) {
        const input = root.querySelector('[data-client-field="password"]');
        input.type = input.type === 'password' ? 'text' : 'password';
        event.target.closest('[data-toggle-password]').textContent = input.type === 'password' ? 'Mostrar' : 'Ocultar';
        return;
      }
      if (event.target.closest('[data-copy-password]')) return copyPassword(root.querySelector('[data-client-field="password"]').value).catch(options.onError);
      if (event.target.closest('[data-save-client]')) {
        const client = portal.client;
        const body = { name: root.querySelector('[data-client-field="name"]').value.trim(), email: root.querySelector('[data-client-field="email"]').value.trim(), phone: root.querySelector('[data-client-field="phone"]').value.trim(), password: root.querySelector('[data-client-field="password"]').value, active: root.querySelector('[data-client-field="active"]').checked };
        return api(`/client/admin/clients/${client.id}`, { method: 'PATCH', body: JSON.stringify(body) }).then(() => { if (body.password) revealedPasswords.set(client.id, body.password); options.onNotice?.('Acesso guardado com sucesso.', 'success'); return refresh(client.id); }).catch(options.onError);
      }
      if (event.target.closest('[data-delete-client]')) {
        const client = portal.client;
        if (!window.confirm(`Apagar ${client.name} e todas as suas músicas, reservas e sessões? Esta ação não pode ser revertida.`)) return;
        return api(`/client/admin/clients/${client.id}`, { method: 'DELETE', body: JSON.stringify({}) }).then(() => { revealedPasswords.delete(client.id); options.onNotice?.('Cliente apagado.', 'success'); return refresh(); }).catch(options.onError);
      }
      const add = event.target.closest('[data-client-add]');
      if (add) {
        const type = add.dataset.clientAdd;
        const category = add.dataset.trackCategory || 'mix-master';
        const body = type === 'tracks' ? { title: category === 'recording' ? 'Nova gravação' : 'Nova música', stage: 'start', category, amount: 0, paymentStatus: 'pending' } : { service: 'Nova reserva', startsAt: '', amount: 0, paymentStatus: 'pending' };
        return api(`/client/admin/${type}/${portal.client.id}`, { method: 'POST', body: JSON.stringify(body) }).then(() => {
          if (type === 'tracks') options.onNotice?.(category === 'recording' ? 'Gravação criada. Adiciona agora o ficheiro de áudio.' : 'Música criada.', 'success');
          return refresh();
        }).catch(options.onError);
      }
      const playVersion = event.target.closest('[data-admin-version-play]');
      if (playVersion) return playAdminVersion(playVersion.dataset.trackId, playVersion.dataset.adminVersionPlay).catch(options.onError);
      const seekComment = event.target.closest('[data-admin-comment-seek]');
      if (seekComment) return playAdminVersion(seekComment.dataset.trackId, seekComment.dataset.versionId, Number(seekComment.dataset.adminCommentSeek || 0)).catch(options.onError);
      const deleteVersion = event.target.closest('[data-admin-version-delete]');
      if (deleteVersion) {
        if (!window.confirm('Apagar esta versão e todos os comentários associados?')) return;
        return api(`/client/admin/tracks/${encodeURIComponent(deleteVersion.dataset.trackId)}/versions/${encodeURIComponent(deleteVersion.dataset.adminVersionDelete)}`, { method: 'DELETE', body: JSON.stringify({}) }).then(() => { options.onNotice?.('Versão apagada.', 'success'); return refresh(); }).catch(options.onError);
      }
      const commentsToggle = event.target.closest('[data-toggle-admin-comments]');
      if (commentsToggle) {
        const trackId = commentsToggle.dataset.toggleAdminComments;
        const panel = commentsToggle.nextElementSibling;
        const opening = panel?.hidden !== false;
        if (panel) panel.hidden = !opening;
        commentsToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
        if (opening) openAdminComments.add(trackId); else openAdminComments.delete(trackId);
        return;
      }
      const editComment = event.target.closest('[data-admin-comment-edit-open]');
      if (editComment) {
        const row = editComment.closest('[data-admin-comment-row]');
        row.querySelector('[data-admin-comment-body]').hidden = true;
        row.querySelector('[data-admin-comment-actions]').hidden = true;
        row.querySelector('[data-admin-comment-edit]').hidden = false;
        return;
      }
      const cancelCommentEdit = event.target.closest('[data-admin-comment-edit-cancel]');
      if (cancelCommentEdit) {
        const row = cancelCommentEdit.closest('[data-admin-comment-row]');
        row.querySelector('[data-admin-comment-body]').hidden = false;
        row.querySelector('[data-admin-comment-actions]').hidden = false;
        row.querySelector('[data-admin-comment-edit]').hidden = true;
        return;
      }
      const deleteComment = event.target.closest('[data-admin-comment-delete]');
      if (deleteComment) {
        if (!window.confirm('Apagar este comentário?')) return;
        return api(`/client/admin/tracks/${encodeURIComponent(deleteComment.dataset.trackId)}/comments/${encodeURIComponent(deleteComment.dataset.adminCommentDelete)}`, { method: 'DELETE', body: JSON.stringify({}) }).then(() => { options.onNotice?.('Comentário apagado.', 'success'); return refresh(); }).catch(options.onError);
      }
      const remove = event.target.closest('[data-delete]');
      if (remove && window.confirm('Remover este registo?')) return api(`/client/admin/${remove.dataset.delete}/${remove.dataset.id}`, { method: 'DELETE', body: JSON.stringify({}) }).then(() => refresh()).catch(options.onError);
      const saveRecord = event.target.closest('[data-save-record]');
      if (saveRecord) { const card = saveRecord.closest('[data-item]'); return api(`/client/admin/${card.dataset.item}/${card.dataset.id}`, { method: 'PATCH', body: JSON.stringify(payload(card)) }).then(() => { options.onNotice?.('Registo guardado.', 'success'); return refresh(); }).catch(options.onError); }
      const saveAppointment = event.target.closest('[data-save-appointment]');
      if (saveAppointment) { const card = saveAppointment.closest('[data-appointment]'); return api(`/studio/appointments/${card.dataset.appointment}`, { method: 'PATCH', body: JSON.stringify(appointmentPayload(card)) }).then(() => { options.onNotice?.('Marcação guardada.', 'success'); return refresh(); }).catch(options.onError); }
      const deleteAppointment = event.target.closest('[data-delete-appointment]');
      if (deleteAppointment && window.confirm('Apagar esta marcação? Esta ação não pode ser revertida.')) return api(`/studio/appointments/${deleteAppointment.dataset.deleteAppointment}`, { method: 'DELETE', body: JSON.stringify({}) }).then(() => { options.onNotice?.('Marcação apagada.', 'success'); return refresh(); }).catch(options.onError);
    });
    root.addEventListener('input', event => {
      if (!event.target.matches('[data-client-field="password"]')) return;
      const copy = root.querySelector('[data-copy-password]');
      if (copy) copy.disabled = !event.target.value;
    });
    root.addEventListener('change', event => {
      if (!event.target.matches('[data-field="requestedService"]')) return;
      const card = event.target.closest('[data-item="tracks"]');
      const enabled = ['master', 'mix-master'].includes(event.target.value);
      const checkbox = card?.querySelector('[data-field="masterFinalized"]');
      const hint = card?.querySelector('[data-master-finalization-hint]');
      if (checkbox) { checkbox.disabled = !enabled; if (!enabled) checkbox.checked = false; }
      if (hint) hint.hidden = enabled;
    });
    root.addEventListener('submit', event => {
      const createPlan = event.target.closest('[data-plan-create]');
      if (createPlan) {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(createPlan));
        const button = createPlan.querySelector('button[type="submit"]'); button.disabled = true;
        return api(`/client/admin/clients/${encodeURIComponent(portal.client.id)}/plan`, { method: 'POST', body: JSON.stringify({ ...values, monthlyFee: Number(values.monthlyFee), monthlyRentalHours: Number(values.monthlyRentalHours), monthlyMixCredits: Number(values.monthlyMixCredits) }) }).then(() => { options.onNotice?.('Plano mensal ativado. As reservas elegíveis foram associadas.', 'success'); return refresh(portal.client.id); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const planSettings = event.target.closest('[data-plan-settings]');
      if (planSettings) {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(planSettings));
        if (values.status === 'cancelled' && !window.confirm('Terminar o plano mensal? Os ciclos e utilizações existentes ficam guardados, mas não haverá novos créditos.')) return;
        const button = planSettings.querySelector('button[type="submit"]'); button.disabled = true;
        return api(`/client/admin/plans/${encodeURIComponent(portal.plan.id)}`, { method: 'PATCH', body: JSON.stringify({ ...values, monthlyFee: Number(values.monthlyFee), monthlyRentalHours: Number(values.monthlyRentalHours), monthlyMixCredits: Number(values.monthlyMixCredits) }) }).then(() => { options.onNotice?.(values.status === 'cancelled' ? 'Plano terminado; o histórico foi preservado.' : 'Definições do plano guardadas.', 'success'); return refresh(portal.client.id); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const planAdjustment = event.target.closest('[data-plan-adjustment]');
      if (planAdjustment) {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(planAdjustment));
        const button = planAdjustment.querySelector('button[type="submit"]'); button.disabled = true;
        return api(`/client/admin/plans/${encodeURIComponent(portal.plan.id)}/adjustments`, { method: 'POST', body: JSON.stringify({ hoursDelta: Number(values.hoursDelta), reason: values.reason }) }).then(() => { options.onNotice?.('Ajuste de horas registado.', 'success'); return refresh(portal.client.id); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const cyclePayment = event.target.closest('[data-plan-cycle]');
      if (cyclePayment) {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(cyclePayment));
        const button = cyclePayment.querySelector('button[type="submit"]'); button.disabled = true;
        return api(`/client/admin/plans/${encodeURIComponent(portal.plan.id)}/cycles/${encodeURIComponent(cyclePayment.dataset.planCycle)}`, { method: 'PATCH', body: JSON.stringify({ ...values, amount: Number(values.amount), paidAmount: Number(values.paidAmount) }) }).then(() => { options.onNotice?.('Pagamento do ciclo guardado.', 'success'); return refresh(portal.client.id); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const upload = event.target.closest('[data-admin-track-upload]');
      if (upload) {
        event.preventDefault();
        const button = upload.querySelector('button'); button.disabled = true;
        return fetch(`${apiBase}/client/admin/tracks/${encodeURIComponent(upload.dataset.adminTrackUpload)}/versions`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}`, 'X-CMS-CSRF': getCsrf() }, body: new FormData(upload) }).then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Não foi possível enviar a versão.'); return refresh(); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const commentEdit = event.target.closest('[data-admin-comment-edit]');
      if (commentEdit) {
        event.preventDefault();
        const button = commentEdit.querySelector('button[type="submit"]'); button.disabled = true;
        return api(`/client/admin/tracks/${encodeURIComponent(commentEdit.dataset.trackId)}/comments/${encodeURIComponent(commentEdit.dataset.adminCommentEdit)}`, { method: 'PATCH', body: JSON.stringify({ body: new FormData(commentEdit).get('body') }) }).then(() => { options.onNotice?.('Comentário atualizado.', 'success'); return refresh(); }).catch(options.onError).finally(() => { button.disabled = false; });
      }
      const comment = event.target.closest('[data-admin-track-comment]');
      if (comment) {
        event.preventDefault();
        const button = comment.querySelector('button'); button.disabled = true;
        const form = new FormData(comment);
        const versionId = form.get('versionId');
        const audio = comment.closest('[data-item="tracks"]')?.querySelector('[data-admin-track-audio]');
        const positionSeconds = audio?.dataset.versionId === versionId ? Math.floor(audio.currentTime || 0) : 0;
        return api(`/client/admin/tracks/${encodeURIComponent(comment.dataset.adminTrackComment)}/comments`, { method: 'POST', body: JSON.stringify({ body: form.get('body'), versionId, positionSeconds }) }).then(() => refresh()).catch(options.onError).finally(() => { button.disabled = false; });
      }
    });
    return refresh();
  }
  return { mount };
})();
