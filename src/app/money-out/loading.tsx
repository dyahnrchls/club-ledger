import { Bone, ListSkeleton, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="money out" back="/">
      <Bone h={96} style={{ borderRadius: 16 }} />
      <ListSkeleton rows={4} />
    </SkeletonScreen>
  );
}
