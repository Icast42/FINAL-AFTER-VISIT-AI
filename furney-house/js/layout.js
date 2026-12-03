// Layout-only helpers for phones: fade the edges of the horizontally scrolling Floor / X-ray bars
// so a clipped button ("Stud…") reads as "scroll for more" instead of a broken layout.
const bars = document.querySelectorAll(".xr-bar");
function edge(b) {
  const max = b.scrollWidth - b.clientWidth;
  b.classList.toggle("fade-l", max > 2 && b.scrollLeft > 2);
  b.classList.toggle("fade-r", max > 2 && b.scrollLeft < max - 2);
}
bars.forEach((b) => b.addEventListener("scroll", () => edge(b), { passive: true }));
const all = () => bars.forEach(edge);
addEventListener("resize", all);
if (window.ResizeObserver) { const ro = new ResizeObserver(all); bars.forEach((b) => ro.observe(b)); }
all();
