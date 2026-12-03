export const profiles = {
  'linux-python': { os: 'Linux', tools: ['Git', 'Python 3'], label: 'Ubuntu · Python' },
  'linux-node': { os: 'Linux', tools: ['Git', 'Node.js', 'npm'], label: 'Ubuntu · Node.js' },
  'windows-dotnet': { os: 'Windows', tools: ['Git', '.NET SDK'], label: 'Windows Server · .NET' },
  'windows-python': { os: 'Windows', tools: ['Git', 'Python 3'], label: 'Windows Server · Python' },
};
export const fields = {
  profile: { type: 'string', enum: Object.keys(profiles) },
  hours: { type: 'integer', enum: [2, 4, 8, 24] },
  model: { type: 'string', enum: ['none', 'qwen2.5:1.5b'] },
};
export const schema = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['supported', 'clarify', 'out_of_catalog'] },
    ...fields,
    note: { type: 'string' },
  },
  required: ['decision', 'profile', 'hours', 'model', 'note'],
  additionalProperties: false,
};
export function validatePlan(plan) {
  return !!plan && fields.profile.enum.includes(plan.profile)
    && fields.hours.enum.includes(plan.hours) && fields.model.enum.includes(plan.model)
    && (plan.model === 'none' || profiles[plan.profile].os === 'Linux');
}
export function catalogPlan(prompt) {
  const request = prompt.toLowerCase();
  const dotnet = /\.net|dotnet/.test(request);
  const windows = /windows|win32|powershell/.test(request);
  const linux = /linux|ubuntu|bash/.test(request);
  const python = /python/.test(request);
  const node = /node|javascript|typescript/.test(request);
  const ai = /ollama|qwen|\bllm\b|inferência|modelo local/.test(request);
  const unsupported = /\bgpu\b|\bkubernetes\b|\bk8s\b|\bpostgres\b|\bmysql\b|\bdocker\b|\bazure\b|\bgcp\b|\bterraform\b|\brdp\b/.test(request);
  const profile = (windows || dotnet) ? (python ? 'windows-python' : 'windows-dotnet') : (node ? 'linux-node' : 'linux-python');
  const duration = /(\d+)\s*(?:horas?\b|h\b)/.exec(request);
  const hours = duration ? Number(duration[1]) : 4;
  const model = ai ? 'qwen2.5:1.5b' : 'none';
  if (unsupported || (linux && dotnet) || ((windows || dotnet) && (node || ai)) || !validatePlan({ profile, hours, model })) {
    return { decision: 'out_of_catalog', note: 'Revise os requisitos e use os perfis do catálogo, com duração de 2, 4, 8 ou 24 horas.' };
  }
  if ((windows && linux) || (python && node) || !(windows || linux || python || node || ai || dotnet) || (dotnet && python)) {
    return { decision: 'clarify', note: 'Informe um sistema operacional e uma stack principal para esta solicitação.' };
  }
  return { decision: 'supported', profile, hours, model, note: 'Confira se o perfil e a duração atendem à sua solicitação.' };
}
export const handoff = (job) => {
  const profile = profiles[job.profile];
  const lines = [
    '# Entrega do ambiente', '', 'Solicitação: ' + job.id, 'Responsável: ' + job.owner,
    'Perfil: ' + profile.label, 'Ferramentas: ' + profile.tools.join(', '),
    'Validade: ' + new Date(job.expires * 1000).toISOString(),
    'Status: ' + job.state, 'Modo: ' + (job.demo ? 'simulação' : 'AWS'),
    '', '## Acesso e administração', '',
  ];
  if (job.demo) lines.push('Simulação local. Nenhum acesso AWS foi criado.');
  else lines.push(
    'Use sua sessão AWS IAM Identity Center na região ' + job.region + '. Abra o Systems Manager → Session Manager.',
    'Instância: ' + job.instance + '. Use o perfil SSO autorizado para esta instância.',
    '', 'Com AWS CLI e Session Manager plugin:', '',
    '    aws ssm start-session --region ' + job.region + ' --target ' + job.instance + ' --document-name SSM-SessionManagerRunShell --profile SEU_PERFIL_SSO',
    '', job.profile.startsWith('linux') ? 'O usuário da sessão pode usar sudo na VM de POC conforme a configuração da imagem.' :
      'Use o PowerShell da sessão. Confirme na imagem aprovada os direitos de administrador do usuário da sessão.',
  );
  if (job.model !== 'none') lines.push('', 'Modelo local: ' + job.model, '', '    ollama run ' + job.model,
    'API Ollama: http://127.0.0.1:11434 (dentro da VM).');
  lines.push('', 'Salve seus resultados antes do vencimento. Use Encerrar no portal para liberar o ambiente antecipadamente.');
  return lines.join('\n');
};
