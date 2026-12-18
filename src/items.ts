export const ITEMS = [
  { id: "craftable", name: "Tour of Duty Ticket", sku: "725;6", craftable: true },
  { id: "non-craftable", name: "Non-Craftable Tour of Duty Ticket", sku: "725;6;uncraftable", craftable: false },
] as const;

export type Item = (typeof ITEMS)[number];
export type ItemId = Item["id"];

export const ITEM_IMAGE_URL =
  "https://community.steamstatic.com/economy/image/fWFc82js0fmoRAP-qOIPu5THSWqfSmTELLqcUywGkijVjZULUrsm1j-9xgEGegouSRLhsz1Xt8TnH_WJRuNVy49itMUB32JtklgoN7OzZTQxJFPEV_lfBa1irV-9C3Zr6sU6AdH457UBdvwbXdU/128fx128f";
