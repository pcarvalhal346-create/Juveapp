// Dados estáticos (usados quando não há ligação ou como conteúdo fixo).
// O plantel é um ponto de partida: a app tenta sempre carregar a versão atual da API primeiro.

export const CLUB = {
  name: 'Juventus',
  fullName: 'Juventus Football Club',
  founded: '1 de novembro de 1897',
  city: 'Turim, Itália',
  stadium: 'Allianz Stadium',
  capacity: '41 507',
  nicknames: ['La Vecchia Signora', 'Bianconeri', 'La Fidanzata d\'Italia', 'Le Zebre'],
  colors: 'Preto e branco',
};

export const TROPHIES = [
  { n: 36, t: 'Campeonatos de Itália (Serie A)' },
  { n: 15, t: 'Taças de Itália' },
  { n: 9, t: 'Supertaças de Itália' },
  { n: 2, t: 'Taças dos Campeões / Liga dos Campeões' },
  { n: 3, t: 'Taças UEFA' },
  { n: 1, t: 'Taça das Taças' },
  { n: 2, t: 'Supertaças Europeias' },
  { n: 2, t: 'Taças Intercontinentais' },
];

export const HISTORY = [
  ['1897', 'Fundação por estudantes do Liceo Massimo d\'Azeglio, em Turim.'],
  ['1903', 'Adoção do equipamento às riscas pretas e brancas, inspirado no Notts County.'],
  ['1905', 'Primeiro título de campeão de Itália.'],
  ['1923', 'A família Agnelli assume a presidência do clube.'],
  ['1931–35', 'Cinco títulos consecutivos — o "Quinquennio d\'Oro".'],
  ['1977', 'Primeiro troféu europeu: a Taça UEFA.'],
  ['1985', 'Primeira Taça dos Campeões Europeus, em Bruxelas.'],
  ['1996', 'Vitória na Liga dos Campeões frente ao Ajax, em Roma.'],
  ['2011', 'Inauguração do novo estádio em Turim.'],
  ['2012–20', 'Nove campeonatos consecutivos — recorde do futebol italiano.'],
  ['2024', '15.ª Taça de Itália.'],
];

export const LEGENDS = [
  'Giampiero Boniperti', 'Omar Sívori', 'John Charles', 'Dino Zoff', 'Gaetano Scirea',
  'Michel Platini', 'Roberto Baggio', 'Alessandro Del Piero', 'Gianluigi Buffon',
  'Pavel Nedvěd', 'Zinédine Zidane', 'Giorgio Chiellini', 'Andrea Pirlo', 'Cristiano Ronaldo',
];

// Plantel de referência (fallback). Pode estar desatualizado — a API é consultada primeiro.
export const SQUAD_FALLBACK = [
  { name: 'Michele Di Gregorio', pos: 'Guarda-redes' },
  { name: 'Mattia Perin', pos: 'Guarda-redes' },
  { name: 'Carlo Pinsoglio', pos: 'Guarda-redes' },
  { name: 'Gleison Bremer', pos: 'Defesa' },
  { name: 'Federico Gatti', pos: 'Defesa' },
  { name: 'Pierre Kalulu', pos: 'Defesa' },
  { name: 'Lloyd Kelly', pos: 'Defesa' },
  { name: 'Andrea Cambiaso', pos: 'Defesa' },
  { name: 'Juan Cabal', pos: 'Defesa' },
  { name: 'Manuel Locatelli', pos: 'Médio' },
  { name: 'Khéphren Thuram', pos: 'Médio' },
  { name: 'Teun Koopmeiners', pos: 'Médio' },
  { name: 'Weston McKennie', pos: 'Médio' },
  { name: 'Vasilije Adžić', pos: 'Médio' },
  { name: 'Kenan Yıldız', pos: 'Avançado' },
  { name: 'Francisco Conceição', pos: 'Avançado' },
  { name: 'Edon Zhegrova', pos: 'Avançado' },
  { name: 'Dušan Vlahović', pos: 'Avançado' },
  { name: 'Jonathan David', pos: 'Avançado' },
  { name: 'Loïs Openda', pos: 'Avançado' },
];

export const QUIZ = [
  { q: 'Em que ano foi fundada a Juventus?', a: ['1897', '1899', '1905', '1923'], c: 0 },
  { q: 'Em que cidade joga a Juventus?', a: ['Milão', 'Turim', 'Génova', 'Roma'], c: 1 },
  { q: 'Que clube inglês inspirou as riscas pretas e brancas?', a: ['Newcastle', 'Fulham', 'Notts County', 'Derby County'], c: 2 },
  { q: 'Contra quem venceu a Juventus a Liga dos Campeões de 1996?', a: ['Ajax', 'Borussia Dortmund', 'Real Madrid', 'Milan'], c: 0 },
  { q: 'Quantos campeonatos consecutivos venceu a Juventus entre 2012 e 2020?', a: ['7', '8', '9', '10'], c: 2 },
  { q: 'Qual destes jogadores NÃO jogou na Juventus?', a: ['Pavel Nedvěd', 'Michel Platini', 'Paolo Maldini', 'Zinédine Zidane'], c: 2 },
  { q: 'Que alcunha significa "A Velha Senhora"?', a: ['La Vecchia Signora', 'I Bianconeri', 'Le Zebre', 'La Signora Nera'], c: 0 },
  { q: 'Que família está ligada à Juventus desde 1923?', a: ['Berlusconi', 'Agnelli', 'Moratti', 'Sensi'], c: 1 },
  { q: 'Qual é o recordista de jogos pela Juventus?', a: ['Gianluigi Buffon', 'Alessandro Del Piero', 'Gaetano Scirea', 'Giorgio Chiellini'], c: 1 },
  { q: 'Em que ano foi inaugurado o atual estádio da Juventus?', a: ['2006', '2009', '2011', '2014'], c: 2 },
];

export const NEWS_FEEDS = {
  pt: { label: 'Portugal', sources: [{ type: 'gnews', q: 'Juventus', hl: 'pt-PT', gl: 'PT', ceid: 'PT:pt-150' }] },
  it: { label: 'Itália', sources: [
    { type: 'rss', url: 'https://www.juventusnews24.com/feed/', name: 'Juventus News 24' },
    { type: 'rss', url: 'https://www.tuttojuve.com/rss/', name: 'TuttoJuve' },
    { type: 'gnews', q: 'Juventus', hl: 'it', gl: 'IT', ceid: 'IT:it' },
  ] },
  en: { label: 'Internacional', sources: [{ type: 'gnews', q: 'Juventus FC', hl: 'en-GB', gl: 'GB', ceid: 'GB:en' }] },
  br: { label: 'Brasil', sources: [{ type: 'gnews', q: 'Juventus', hl: 'pt-BR', gl: 'BR', ceid: 'BR:pt-419' }] },
};
