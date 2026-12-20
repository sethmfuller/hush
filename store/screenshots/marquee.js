// Size the popup to its content and centre it vertically.
window.fitPopup = () => {
  const f = document.getElementById('frame');
  const h = f.contentDocument.documentElement.scrollHeight;
  f.style.height = `${h}px`;
  document.getElementById('popup').style.top = `${Math.round((innerHeight - h - 2) / 2)}px`;
  return h;
};
