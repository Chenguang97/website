export function immutableCopy(value) {
  const copy = JSON.parse(JSON.stringify(value));
  const freeze = (item) => {
    if (item && typeof item === "object") { Object.values(item).forEach(freeze); Object.freeze(item); }
    return item;
  };
  return freeze(copy);
}
