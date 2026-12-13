import { graphql } from './client';

/** One page pinned to the left end of the footer: the signed-in person's own. */
export interface PagePin {
  id: string;
  /** The whole address inside Orknux - path, query and fragment. */
  address: string;
  title: string;
  position: number;
}

const FIELDS = 'id address title position';

/** The signed-in person's pins, in order. */
export async function fetchPagePins(): Promise<PagePin[]> {
  const data = await graphql<{ pagePins: PagePin[] }>(`query PagePins { pagePins { ${FIELDS} } }`);
  return data.pagePins;
}

/** Pins an address at the end of the row; one already pinned is left as it is. Answers the whole row. */
export async function pinPage(address: string, title: string): Promise<PagePin[]> {
  const data = await graphql<{ pinPage: PagePin[] }>(
    `mutation PinPage($address: String!, $title: String!) { pinPage(address: $address, title: $title) { ${FIELDS} } }`,
    { address, title },
  );
  return data.pinPage;
}

export async function renamePagePin(id: string, title: string): Promise<PagePin[]> {
  const data = await graphql<{ renamePagePin: PagePin[] }>(
    `mutation RenamePagePin($id: ID!, $title: String!) { renamePagePin(id: $id, title: $title) { ${FIELDS} } }`,
    { id, title },
  );
  return data.renamePagePin;
}

/** Every pin the person holds, each once, in the order wanted. */
export async function reorderPagePins(ids: string[]): Promise<PagePin[]> {
  const data = await graphql<{ reorderPagePins: PagePin[] }>(
    `mutation ReorderPagePins($ids: [ID!]!) { reorderPagePins(ids: $ids) { ${FIELDS} } }`,
    { ids },
  );
  return data.reorderPagePins;
}

export async function unpinPage(id: string): Promise<PagePin[]> {
  const data = await graphql<{ unpinPage: PagePin[] }>(`mutation UnpinPage($id: ID!) { unpinPage(id: $id) { ${FIELDS} } }`, { id });
  return data.unpinPage;
}
