import { Bone, ListSkeleton, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="players" back="/">
      <Bone h={48} style={{ borderRadius: 12 }} />
      <ListSkeleton rows={8} />
    </SkeletonScreen>
  );
}
