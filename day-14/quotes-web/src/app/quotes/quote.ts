export interface Quote {
  id: number;
  author: string;
  text: string;
  createdAt: string;
  isDeleted: boolean;
  ownerId: string;
}

/** The only fields the client sends when creating a quote. */
export type NewQuote = Pick<Quote, 'author' | 'text'>;
