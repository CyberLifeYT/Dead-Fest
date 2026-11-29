// Applies saved display settings before the first paint (no flash of the wrong theme or motion).
(function () {
  var s = {};
  try { s = JSON.parse(localStorage.getItem("df.settings") || "{}"); } catch (e) { /* first visit */ }
  var c = navigator.connection || {};
  var low = (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  var slow = c.saveData || /2g/.test(c.effectiveType || "");
  var d = document.documentElement;
  d.dataset.theme = s.theme || "default";
  d.dataset.density = s.density || "comfortable";
  d.dataset.text = s.textSize || "normal";
  if (s.perf === true || (s.perf === undefined && low)) d.classList.add("perf");
  if (s.dataSaver === true || (s.dataSaver === undefined && slow)) d.classList.add("lite");
  if (s.reduceMotion) d.classList.add("calm");
})();
