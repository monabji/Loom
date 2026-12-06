declare module 'nspell' {
  export default function nspell(dictionary: {
    aff: Uint8Array | string;
    dic: Uint8Array | string;
  }): {
    correct(word: string): boolean;
    suggest(word: string): string[];
    spell(word: string): unknown;
  };
}
