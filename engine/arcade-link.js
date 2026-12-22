// arcade: back to the wardrobe, carrying the outfit along; and the picture settings' cog beside it
{ const a = document.getElementById('ys-wardrobe'); if (a) { const up = () => { a.href = YS.look.href('index.html'); }; up(); YS.look.onChange(up); a.addEventListener('pointerdown', up); a.addEventListener('focus', up); YS.picture.button(a); } }
