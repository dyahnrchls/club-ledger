import { Bone, ListSkeleton, SkeletonScreen } from '../../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="session" back="/">
      <section className="card-dark">
        <Bone w={110} h={13} />
        <Bone w="55%" h={30} />
        <Bone w="70%" h={13} />
      </section>
      <Bone w={140} h={18} />
      <ListSkeleton rows={4} />
      <Bone w={140} h={18} />
      <ListSkeleton rows={4} />
    </SkeletonScreen>
  );
}
