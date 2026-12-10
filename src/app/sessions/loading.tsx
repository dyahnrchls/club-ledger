import { Bone, ListSkeleton, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="sessions" back="/">
      <Bone h={64} style={{ borderRadius: 14 }} />
      <ListSkeleton rows={5} />
      <Bone h={64} style={{ borderRadius: 14 }} />
      <Bone h={64} style={{ borderRadius: 14 }} />
    </SkeletonScreen>
  );
}
