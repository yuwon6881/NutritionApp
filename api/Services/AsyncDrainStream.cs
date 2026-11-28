namespace Nutrition.Api.Services;

/// <summary>
/// Sits between a writer and a response body that refuses synchronous I/O. Some writers still make
/// small synchronous writes (System.Text.Json flushes at the end of each value; a ZIP entry writes its
/// data descriptor on dispose), so those land in a buffer, and the buffer reaches the response only
/// through asynchronous writes once it holds <see cref="DrainBytes"/>. Memory stays at about one
/// threshold however large the export grows.
/// </summary>
public sealed class AsyncDrainStream(Stream output) : Stream
{
    public const int DrainBytes = 64 * 1024;
    private readonly MemoryStream pending = new();

    public override bool CanRead => false;
    public override bool CanSeek => false;
    public override bool CanWrite => true;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override void Write(byte[] buffer, int offset, int count) => pending.Write(buffer, offset, count);
    public override void Write(ReadOnlySpan<byte> buffer) => pending.Write(buffer);

    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        pending.Write(buffer.Span);
        await DrainIfFullAsync(cancellationToken);
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
        => WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

    /// <summary>Sends buffered bytes once enough have gathered to be worth a write.</summary>
    public ValueTask DrainIfFullAsync(CancellationToken ct) => pending.Length >= DrainBytes ? new(DrainAsync(ct)) : ValueTask.CompletedTask;

    /// <summary>Sends everything buffered so far.</summary>
    public async Task DrainAsync(CancellationToken ct)
    {
        if (pending.Length == 0) return;
        await output.WriteAsync(pending.GetBuffer().AsMemory(0, (int)pending.Length), ct);
        pending.SetLength(0);
    }

    // A synchronous flush only means "nothing more for now"; the bytes leave on the next drain.
    public override void Flush() { }
    public override async Task FlushAsync(CancellationToken cancellationToken)
    {
        await DrainAsync(cancellationToken);
        await output.FlushAsync(cancellationToken);
    }

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing) pending.Dispose();
        base.Dispose(disposing);
    }
}
