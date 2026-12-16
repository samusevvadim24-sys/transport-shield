export const priceError = "Укажите оба тарифа от 0,01 до 99 999 999,99 BYN с точностью до копейки";

export function validPrices(medical: unknown, mechanic: unknown) {
  return [medical, mechanic].every((price) =>
    typeof price === "number" && price > 0 && price < 100_000_000 && Number(price.toFixed(2)) === price,
  );
}
