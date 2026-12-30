import Phaser from 'phaser';

// Painted once per resize. Phaser handles drifting clouds and star bursts.
class Valley extends Phaser.Scene {
  create() {
    this.paint();
    this.scale.on('resize', this.paint, this);
    window.addEventListener('piano-win', () => {
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      for (let i = 0; i < 25; i++) {
        const side = i % 2;
        const star = this.add.star(this.scale.width * (side ? .84 : .16), this.scale.height * .55,
          5, 5, 11, [0xffb747, 0xffffff, 0xf58563, 0xffde58][i % 4]);
        this.tweens.add({ targets: star, x: star.x + (Math.random() - .5) * 390,
          y: Math.random() * this.scale.height * .5, angle: 210, alpha: 0,
          duration: 600 + Math.random() * 600, ease: 'Quad.Out', onComplete: () => star.destroy() });
      }
    });
  }
  paint() {
    this.tweens.killAll();
    this.children.removeAll(true);
    const { width: w, height: h } = this.scale;
    const hills = this.add.graphics();
    for (const [x, y, size] of [[.06,.24,1], [.89,.15,.9], [.22,.39,.62], [.99,.37,1.4], [.44,.13,.4]]) {
      const cloud = this.add.graphics().fillStyle(0xfffef6);
      cloud.fillRoundedRect(-85, -16, 170, 32, 16).fillCircle(-43, -21, 22)
        .fillCircle(1, -32, 39).fillCircle(40,-22,26);
      cloud.setScale(size).setAlpha(.84).setPosition(w*x,h*y).setDepth(-1);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        this.tweens.add({ targets: cloud, x: w*x+35, yoyo:true, repeat:-1, duration:9000*size, ease:'Sine.InOut' });
    }
    for (let i = 0; i < 4; i++) {
      const d = i % 2 ? -1 : 1;
      const x = d < 0 ? w : 0;
      hills.fillStyle([0x92d4be, 0x78cbbd, 0x5dbba6, 0x459f96][i]);
      hills.fillEllipse(x + d * .07*w, h*(1.06 + .095*i), w*1.55, h*1.29);
      for (let k = 0; k < 16; k++) {
        const t = k * .036;
        const px = x + d * t * w;
        const py = h*(1.06 + .095*i - .645 * Math.sqrt(1-((t-.07)/.775)**2));
        const size = (k*13+i*41)%52+24;
        hills.fillEllipse(px,py, size*.68, size*1.7);
      }
    }
    for (let k = 0; k < 68; k++) {
      const x = k*173 % w, y = h*(.78 + ((k*41)%24)/100);
      hills.fillStyle(k%4 ? 0x78d0ae : 0xffed9d).fillEllipse(x,y,9,5);
      if (k%4 === 0) hills.fillEllipse(x,y,5,11);
    }
  }
}

new Phaser.Game({ type: Phaser.CANVAS, parent:'sky', transparent:true, audio:{ noAudio:true },
  scale:{ mode:Phaser.Scale.RESIZE }, scene:Valley, banner:false, fps:{ target:30 } });
