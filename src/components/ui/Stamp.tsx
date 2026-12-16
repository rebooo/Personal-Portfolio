import type { Biome } from '../../types/chunk';

// Tiny postage illustrations shared by the map, dispatch and travel journal.
const inks: Record<string, string> = {
  k: '#202943', b: '#41496c', w: '#fff6d9', a: '#ffce57', o: '#ef8437',
  r: '#d64449', t: '#57dbcd', g: '#279887', p: '#ff96b1', s: '#9c6550', f: '#f6bf8d',
};
const art = {
  plains: [
    '.....kk.....','....krrk.kk.','...krpprksk.','..krpwwprsk.','.krpwaawprk.',
    'krraaaaaarrk','kkwwwwwwwwkk','.kwbbwwttwk.','.kwbbwwggwk.','.kwaawwwwwk.',
    '.ksoosssssk.','.kkkkkkkkkk.',
  ],
  workshop: [
    '....kkkk....','...kwwwwk...','..kwbbbbwk..','.kkkkkkkkkk.',
    'kssssssssssk','ksoooooooosk','ksssswwssssk','kkkkkaakkkkk',
    'ksookookoosk','ksooskksoosk','kssssssssssk','.kkkkkkkkkk.',
  ],
  library: [
    '............','..kk....kk..','.kwwkkkkwwk.','kwwwkwwkwwwk','ktwwwaawwwtk',
    'ktwbwbbwbwtk','ktwwwaawwwtk','ktwbwbbwbwtk','ktwwwkkwwwtk','kgkkwwwwkkgk',
    '.kkgkkkkgkk.','...kk..kk...',
  ],
  beacon: [
    '............','............','.kkkkkkkkkk.','kwwwwwwwwwwk','krswwwwwwsrk',
    'kwrswwwwsrwk','kwwrswwsrwwk','kwwwwrrwwwwk','kwwwwwwwwwwk','kaaaaaaaaaak',
    '.kkkkkkkkkk.','............',
  ],
  mountain: [
    '....k.......','...kwk......','..kwwwk..k..','..kwawk.kwk.','.kbwwbkkwwk.',
    '.kbbabkbwbk.','kbsbobbbsbbk','kbbrobsbbbbk','kbborbbrobbk','kboobbbboobk',
    'kbbbbbbbbbbk','kkkkkkkkkkkk',
  ],
  arcade: [
    '............','.....kk.....','....ktk.....','..kkkkkkkk..','.kwwwwwwwwk.',
    '.kwkbwwrrwk.','kwkkkwwaawwk','kwwkwwwwwwwk','ktwwkkkkwwtk','ktwkk..kkwtk',
    '.kk......kk.','............',
  ],
  jimmy: [
    '...kkkkkk...','..kbbbbbbk..','.kbbkkkkbbk.','.kbkkkkkkbk.','.kkffkffffk.',
    '.ksfwffwffk.','.kffkffkffk.','.kffkffkffk.','..ksffffsk..','.krskkkksrk.',
    'kroowffwoork','koooowwooook',
  ],
  compass: [
    '.....kk.....','...kkwwkk...','..kwwwwwwk..','.kwwwwwrrwk.','.kwwwwrrrwk.',
    'kwwwwkrrwwwk','kwwwtbkwwwwk','.kwtttwwwwk.','.kwttwwwwwk.','..kwwwwwwk..',
    '...kkwwkk...','.....kk.....',
  ],
} satisfies Record<Biome | 'jimmy' | 'compass', string[]>;

export function Stamp({ name }: { name: keyof typeof art }) {
  const paths: Record<string, string> = {};
  art[name].forEach((row, y) => [...row].forEach((ink, x) => {
    if (ink !== '.') paths[ink] = (paths[ink] ?? '') + `M${x} ${y}h1v1h-1z`;
  }));
  return <svg viewBox="0 0 12 12" className="stamp" shapeRendering="crispEdges" aria-hidden="true">
    {Object.entries(paths).map(([ink, d]) => <path key={ink} fill={inks[ink]} d={d} />)}
  </svg>;
}
