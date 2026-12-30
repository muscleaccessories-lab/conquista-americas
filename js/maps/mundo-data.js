// Mapa "Mundo": divisão própria em 40 territórios e 7 regiões, por grandes conjuntos físicos
// (bacias, planaltos, penínsulas e arcos de ilhas), não por fronteiras políticas.

export const REGIONS = [
  { id: 'america-norte', name: 'América do Norte', bonus: 4, tint: '#cddded' },
  { id: 'america-latina', name: 'América Latina', bonus: 4, tint: '#cfe3cf' },
  { id: 'europa', name: 'Europa', bonus: 6, tint: '#ddd3ea' },
  { id: 'africa', name: 'África', bonus: 5, tint: '#f1dfbd' },
  { id: 'eurasia', name: 'Eurásia Interior', bonus: 6, tint: '#efd0cb' },
  { id: 'moncoes', name: 'Ásia das Monções', bonus: 7, tint: '#dfe3b4' },
  { id: 'oceania', name: 'Insulíndia e Oceania', bonus: 3, tint: '#c2e0e0' },
];

export const TERRITORIES = [
  // América do Norte
  { id: 'artico', name: 'Ártico e Groenlândia', region: 'america-norte', adj: ['pacifico', 'pradarias', 'grandes-lagos', 'nordicos'] },
  { id: 'pacifico', name: 'Costa do Pacífico', region: 'america-norte', adj: ['artico', 'pradarias', 'mesoamerica', 'lena-amur'] },
  { id: 'pradarias', name: 'Rochosas e Pradarias', region: 'america-norte', adj: ['artico', 'pacifico', 'grandes-lagos', 'golfo-apalaches', 'mesoamerica'] },
  { id: 'grandes-lagos', name: 'Grandes Lagos', region: 'america-norte', adj: ['artico', 'pradarias', 'golfo-apalaches'] },
  { id: 'golfo-apalaches', name: 'Golfo e Apalaches', region: 'america-norte', adj: ['pradarias', 'grandes-lagos', 'mesoamerica'] },
  // América Latina
  { id: 'mesoamerica', name: 'México, Istmo e Caribe', region: 'america-latina', adj: ['pacifico', 'pradarias', 'golfo-apalaches', 'orinoco'] },
  { id: 'orinoco', name: 'Orinoco e Guianas', region: 'america-latina', adj: ['mesoamerica', 'andes', 'amazonia'] },
  { id: 'amazonia', name: 'Amazônia', region: 'america-latina', adj: ['orinoco', 'andes', 'planalto-brasileiro'] },
  { id: 'andes', name: 'Andes Centrais', region: 'america-latina', adj: ['orinoco', 'amazonia', 'planalto-brasileiro', 'cone-sul'] },
  { id: 'planalto-brasileiro', name: 'Planalto Brasileiro', region: 'america-latina', adj: ['amazonia', 'andes', 'cone-sul', 'congo'] },
  { id: 'cone-sul', name: 'Pampa e Patagônia', region: 'america-latina', adj: ['andes', 'planalto-brasileiro'] },
  // Europa
  { id: 'nordicos', name: 'Terras Nórdicas', region: 'europa', adj: ['artico', 'reno-canal', 'volga'] },
  { id: 'reno-canal', name: 'Reno e Canal da Mancha', region: 'europa', adj: ['nordicos', 'galia-iberia', 'alpes-balcas', 'vistula-dniepre'] },
  { id: 'galia-iberia', name: 'Gália e Ibéria', region: 'europa', adj: ['reno-canal', 'alpes-balcas', 'magrebe'] },
  { id: 'alpes-balcas', name: 'Alpes, Itália e Bálcãs', region: 'europa', adj: ['reno-canal', 'galia-iberia', 'vistula-dniepre', 'levante', 'magrebe'] },
  { id: 'vistula-dniepre', name: 'Vístula e Dniepre', region: 'europa', adj: ['reno-canal', 'alpes-balcas', 'volga'] },
  { id: 'volga', name: 'Planície do Volga', region: 'europa', adj: ['nordicos', 'vistula-dniepre', 'levante', 'estepes', 'ob-ienissei'] },
  // África
  { id: 'magrebe', name: 'Magrebe', region: 'africa', adj: ['galia-iberia', 'alpes-balcas', 'nilo', 'niger-guine'] },
  { id: 'nilo', name: 'Vale do Nilo', region: 'africa', adj: ['magrebe', 'niger-guine', 'congo', 'grande-vale', 'levante'] },
  { id: 'niger-guine', name: 'Níger e Guiné', region: 'africa', adj: ['magrebe', 'nilo', 'congo'] },
  { id: 'congo', name: 'Bacia do Congo', region: 'africa', adj: ['niger-guine', 'nilo', 'grande-vale', 'austral', 'planalto-brasileiro'] },
  { id: 'grande-vale', name: 'Chifre e Grande Vale', region: 'africa', adj: ['nilo', 'congo', 'austral', 'arabia', 'deca'] },
  { id: 'austral', name: 'Kalahari e Madagascar', region: 'africa', adj: ['congo', 'grande-vale'] },
  // Eurásia Interior
  { id: 'levante', name: 'Anatólia e Mesopotâmia', region: 'eurasia', adj: ['alpes-balcas', 'volga', 'nilo', 'arabia', 'planalto-persa'] },
  { id: 'arabia', name: 'Península Arábica', region: 'eurasia', adj: ['levante', 'planalto-persa', 'grande-vale'] },
  { id: 'planalto-persa', name: 'Planalto Persa', region: 'eurasia', adj: ['levante', 'arabia', 'estepes', 'ganges'] },
  { id: 'estepes', name: 'Estepes e Pamir', region: 'eurasia', adj: ['volga', 'planalto-persa', 'ob-ienissei', 'tibete-tarim', 'rio-amarelo', 'ganges'] },
  { id: 'ob-ienissei', name: 'Ob e Ienissei', region: 'eurasia', adj: ['volga', 'estepes', 'rio-amarelo', 'lena-amur'] },
  { id: 'lena-amur', name: 'Lena e Amur', region: 'eurasia', adj: ['ob-ienissei', 'rio-amarelo', 'arco-leste', 'pacifico'] },
  // Ásia das Monções
  { id: 'ganges', name: 'Indo e Ganges', region: 'moncoes', adj: ['planalto-persa', 'estepes', 'tibete-tarim', 'deca', 'indochina'] },
  { id: 'deca', name: 'Decã e Ceilão', region: 'moncoes', adj: ['ganges', 'grande-vale'] },
  { id: 'tibete-tarim', name: 'Tibete e Tarim', region: 'moncoes', adj: ['estepes', 'ganges', 'rio-amarelo', 'rio-azul', 'indochina'] },
  { id: 'rio-amarelo', name: 'Gobi e Rio Amarelo', region: 'moncoes', adj: ['estepes', 'ob-ienissei', 'lena-amur', 'tibete-tarim', 'rio-azul', 'arco-leste'] },
  { id: 'rio-azul', name: 'Bacia do Rio Azul', region: 'moncoes', adj: ['tibete-tarim', 'rio-amarelo', 'indochina', 'arco-leste'] },
  { id: 'indochina', name: 'Indochina', region: 'moncoes', adj: ['ganges', 'tibete-tarim', 'rio-azul', 'sonda'] },
  { id: 'arco-leste', name: 'Arco do Leste Asiático', region: 'moncoes', adj: ['lena-amur', 'rio-amarelo', 'rio-azul', 'filipinas-papua'] },
  // Insulíndia e Oceania
  { id: 'sonda', name: 'Ilhas da Sonda', region: 'oceania', adj: ['indochina', 'filipinas-papua', 'outback'] },
  { id: 'filipinas-papua', name: 'Filipinas e Papua', region: 'oceania', adj: ['arco-leste', 'sonda', 'coral'] },
  { id: 'outback', name: 'Deserto Australiano', region: 'oceania', adj: ['sonda', 'coral'] },
  { id: 'coral', name: 'Mar de Coral e Nova Zelândia', region: 'oceania', adj: ['filipinas-papua', 'outback'] },
];

// Ligações que atravessam o mar (desenhadas pontilhadas).
// pacifico-lena-amur cruza o estreito de Bering: sai por uma borda do mapa e entra pela outra.
export const SEA_LINKS = [
  ['pacifico', 'lena-amur'],
  ['artico', 'nordicos'],
  ['artico', 'grandes-lagos'],
  ['galia-iberia', 'magrebe'],
  ['alpes-balcas', 'magrebe'],
  ['arabia', 'planalto-persa'],
  ['arabia', 'grande-vale'],
  ['planalto-brasileiro', 'congo'],
  ['grande-vale', 'deca'],
  ['lena-amur', 'arco-leste'],
  ['rio-azul', 'arco-leste'],
  ['arco-leste', 'filipinas-papua'],
  ['sonda', 'outback'],
  ['filipinas-papua', 'coral'],
];

export const MISSIONS = [
  { id: 'r1', type: 'regions', regions: ['america-norte', 'america-latina', 'africa'], extra: 0 },
  { id: 'r2', type: 'regions', regions: ['europa', 'moncoes', 'oceania'], extra: 0 },
  { id: 'r3', type: 'regions', regions: ['america-norte', 'america-latina', 'eurasia'], extra: 0 },
  { id: 'r4', type: 'regions', regions: ['america-norte', 'europa', 'africa'], extra: 0 },
  { id: 'r5', type: 'regions', regions: ['africa', 'moncoes', 'oceania'], extra: 0 },
  { id: 'r6', type: 'regions', regions: ['america-latina', 'eurasia', 'oceania'], extra: 0 },
];
