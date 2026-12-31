/* 1.50.14 (Євген: «сиджу, чекаю»): після розпізнавання, коли пораховано 0 з N, на екрані має бути наступна дія -
   вікно підтвердження точок (.ck-ov) або повідомлення «Це фото не підходить» (.nf-box); і без «готується». Потрібен ?bmtest. */
(() => {
  const Q = window.BMT && BMT.Q(); if (!Q || !Q.items.length) return 'NEXT skip';
  if (Q.items.some((x) => x.st === 'run' || x.st === 'wait')) return 'NEXT busy';
  const used = Q.items.filter((x) => x.r && x.r.ci_goetze != null && !x.excl).length;
  const act = !!document.querySelector('.ck-ov, .nf-box');
  const prep = /готується/.test((document.querySelector('#q-out') || document.body).innerText.replace(/Дискоїдальне зміщення[^\n]*/g, ''));
  const bad = (used === 0 && !act ? 1 : 0) + (prep ? 1 : 0);
  return 'NEXT used=' + used + '/' + Q.items.length + ' action=' + act + ' FAIL ' + bad + (prep ? ' «готується»' : '');
})()
