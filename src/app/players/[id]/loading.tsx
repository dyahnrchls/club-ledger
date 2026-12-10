import { Bone, ListSkeleton, SkeletonScreen } from '../../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="player" back="/players">
      <div className="grid-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={i === 0 ? 'card-dark' : 'card'} style={{ borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Bone w="50%" h={12} />
            <Bone w="40%" h={26} />
          </div>
        ))}
      </div>
      <div className="card" style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 180 }}>
        {[60, 85, 70, 100, 90, 75].map((h, i) => (
          <Bone key={i} h={(h / 100) * 140} style={{ flex: 1 }} />
        ))}
      </div>
      <Bone w={150} h={18} />
      <ListSkeleton rows={5} />
    </SkeletonScreen>
  );
}
