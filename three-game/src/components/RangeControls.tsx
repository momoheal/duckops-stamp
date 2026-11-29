export default function RangeControls({ onReset, onAddEnemies }: {
  onReset: () => void;
  onAddEnemies: () => void;
}) {
  return (
    <div className="range-controls" role="group" aria-label="靶场控制">
      <button type="button" onClick={onReset}>重置靶场</button>
      <button type="button" onClick={onAddEnemies}>增加敌人</button>
    </div>
  );
}
